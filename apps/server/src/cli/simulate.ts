// Runs demo bot mechanics against a running API (local or staging). Refuses production.
// Usage: pnpm sim:start -- --bots 8 --minutes 30 --customers-every 120
import { parseArgs } from 'node:util';

import { createDb } from '@roadside/database';
import { Simulator } from '@roadside/simulator';

import { loadEnv } from '../env.js';
import { createLogger } from '../infra/logger.js';
import { createRedis } from '../infra/redis.js';
import { createRouting } from '../infra/routing.js';

const { values } = parseArgs({
  options: {
    bots: { type: 'string', default: '6' },
    minutes: { type: 'string', default: '30' },
    'customers-every': { type: 'string', default: '0' },
    accept: { type: 'string', default: '0.8' },
  },
});
const env = loadEnv();
const logger = createLogger(env);
const db = createDb({
  connectionString: env.DATABASE_URL,
  max: 2,
  applicationName: 'roadside-simulator',
});
const redis = createRedis(env.REDIS_URL, logger, 'simulator');

const sim = new Simulator({
  appEnv: env.APP_ENV,
  enabled: env.SIMULATOR_ENABLED,
  baseUrl: env.API_PUBLIC_URL,
  mechanicOrigin: new URL(env.MECHANIC_APP_URL).origin,
  customerOrigin: new URL(env.CUSTOMER_APP_URL).origin,
  extraHeaders: env.ORIGIN_AUTH_SECRET ? { 'x-origin-auth': env.ORIGIN_AUTH_SECRET } : {},
  db: db.db,
  routing: createRouting(env.ORS_API_KEY, redis, logger),
  logger,
});
await sim.start({
  bots: Number(values.bots),
  durationS: Number(values.minutes) * 60,
  customersEveryS: Number(values['customers-every']),
  behaviour: { acceptProbability: Number(values.accept) },
});

const finish = async () => {
  const status = await sim.stop();
  logger.info(
    { jobs: status.bots.reduce((n, b) => n + b.jobsCompleted, 0) },
    'simulation finished',
  );
  redis.disconnect();
  await db.close();
  process.exit(0);
};
process.once('SIGINT', () => void finish());
process.once('SIGTERM', () => void finish());
setInterval(() => {
  if (!sim.running) void finish();
}, 5_000);
