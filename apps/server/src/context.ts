import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

import { createAuth, type Auth } from '@roadside/auth';
import { createDb, type DbHandle } from '@roadside/database';
import type { RoutingProvider } from '@roadside/geospatial';
import { createPushSender, type EmailTransport, type PushSender } from '@roadside/notifications';
import { createStorage, type Storage } from '@roadside/storage';

import { allowedOrigins, type ServerEnv } from './env.js';
import { createEmailTransport } from './infra/email.js';
import { flushSentry } from './infra/sentry.js';
import { startJobQueue, type JobQueue } from './infra/jobs.js';
import { createLogger } from './infra/logger.js';
import { createRealtimePublisher, type RealtimePublisher } from './infra/publisher.js';
import { createRedis, waitForRedis } from './infra/redis.js';
import { createRouting } from './infra/routing.js';
import { createAuthEmailSender } from './modules/identity/auth-email-sender.js';

/** Everything the entry points share. Built once per process. */
export interface AppContext {
  env: ServerEnv;
  logger: Logger;
  db: DbHandle;
  redis: Redis;
  jobs: JobQueue;
  auth: Auth;
  publisher: RealtimePublisher;
  email: EmailTransport;
  storage: Storage;
  routing: RoutingProvider;
  /** Null when VAPID keys are not configured. */
  push: PushSender | null;
  origins: string[];
  /** Set during graceful shutdown; /readyz turns 503. */
  draining: boolean;
  close: () => Promise<void>;
}

export async function createAppContext(
  env: ServerEnv,
  options: { superviseJobs: boolean; logger?: Logger },
): Promise<AppContext> {
  const logger = options.logger ?? createLogger(env);
  const db = createDb({
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    applicationName: 'roadside-server',
    onPoolError: (error) => logger.error({ err: error }, 'postgres pool error'),
  });
  const redis = createRedis(env.REDIS_URL, logger, 'main');
  // Redis is not required to start: without it the service runs degraded (architecture §13.2).
  await waitForRedis(redis).catch((err: unknown) =>
    logger.warn({ err }, 'redis unavailable at startup; continuing degraded'),
  );
  const jobs = await startJobQueue({
    connectionString: env.DATABASE_URL,
    logger,
    supervise: options.superviseJobs,
  });
  const origins = allowedOrigins(env);
  const auth = createAuth({
    db: db.db,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.API_PUBLIC_URL,
    trustedOrigins: origins,
    cookieDomain: env.COOKIE_DOMAIN,
    secureCookies: env.API_PUBLIC_URL.startsWith('https://'),
    clientIpHeader: env.CLIENT_IP_HEADER,
    email: createAuthEmailSender(jobs),
  });

  const context: AppContext = {
    env,
    logger,
    db,
    redis,
    jobs,
    auth,
    publisher: createRealtimePublisher(redis),
    email: createEmailTransport(env),
    routing: createRouting(env.ORS_API_KEY, redis, logger),
    push:
      env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
        ? createPushSender({
            publicKey: env.VAPID_PUBLIC_KEY,
            privateKey: env.VAPID_PRIVATE_KEY,
            subject: env.VAPID_SUBJECT,
          })
        : null,
    storage: createStorage({
      endpoint: env.STORAGE_ENDPOINT,
      accessKeyId: env.STORAGE_ACCESS_KEY_ID,
      secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
      privateBucket: env.STORAGE_PRIVATE_BUCKET,
      publicBucket: env.STORAGE_PUBLIC_BUCKET,
      publicBaseUrl: env.STORAGE_PUBLIC_BASE_URL,
    }),
    origins,
    draining: false,
    async close() {
      await jobs
        .stop(8_000)
        .catch((err: unknown) => logger.error({ err }, 'job queue stop failed'));
      redis.disconnect();
      await db.close();
      await flushSentry().catch(() => false);
    },
  };
  return context;
}
