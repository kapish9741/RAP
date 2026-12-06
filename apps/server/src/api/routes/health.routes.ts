import type { FastifyInstance } from 'fastify';

import { readinessSchema, type Readiness } from '@roadside/contracts';

import type { AppContext } from '../../context.js';

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function healthRoutes(app: FastifyInstance, ctx: AppContext): void {
  // Liveness: the process is up. Never touches dependencies.
  app.get('/healthz', { schema: { hide: true } }, () => ({ status: 'ok' }));

  // Readiness: Postgres and jobs are required; Redis down only degrades (architecture §13.2).
  app.get('/readyz', { schema: { hide: true } }, async (_request, reply) => {
    const [database, redis] = await Promise.all([
      withTimeout(ctx.db.pool.query('SELECT 1'), 2_000).then(
        () => 'up' as const,
        () => 'down' as const,
      ),
      withTimeout(ctx.redis.ping(), 1_000).then(
        () => 'up' as const,
        () => 'degraded' as const,
      ),
    ]);
    const jobs = ctx.jobs.isStarted() ? ('up' as const) : ('down' as const);

    const status: Readiness['status'] =
      ctx.draining || database === 'down' || jobs === 'down'
        ? 'not_ready'
        : redis === 'up'
          ? 'ready'
          : 'degraded';
    const result = readinessSchema.parse({ status, checks: { database, redis, jobs } });
    return reply.status(status === 'not_ready' ? 503 : 200).send(result);
  });
}
