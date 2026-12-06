import { Redis } from 'ioredis';
import type { Logger } from 'pino';

/**
 * Redis holds only ephemeral data (ADR-0004). By default commands fail fast instead of queueing
 * while disconnected, so callers can degrade (e.g. dispatch falls back to Postgres locations).
 * Pub/sub clients for the socket adapter pass `queueWhileDisconnected` so their subscriptions
 * wait for the connection and are restored after a reconnect.
 */
export function createRedis(
  url: string,
  logger: Logger,
  name: string,
  options: { queueWhileDisconnected?: boolean } = {},
): Redis {
  const redis = new Redis(url, {
    connectionName: `roadside-${name}`,
    maxRetriesPerRequest: 2,
    enableOfflineQueue: options.queueWhileDisconnected ?? false,
    lazyConnect: false,
    retryStrategy: (attempt) => Math.min(attempt * 500, 5_000),
  });
  redis.on('error', (error) => logger.warn({ err: error, client: name }, 'redis error'));
  return redis;
}

/** Resolves once connected (or rejects after the timeout), so startup can report a clear error. */
export async function waitForRedis(redis: Redis, timeoutMs = 5_000): Promise<void> {
  if (redis.status === 'ready') return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Redis connection timed out')), timeoutMs);
    redis.once('ready', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}
