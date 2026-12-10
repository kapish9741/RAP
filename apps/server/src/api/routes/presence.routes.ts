import { timingSafeEqual } from 'node:crypto';

import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  liveMechanicSchema,
  locationAckSchema,
  locationFixSchema,
  presenceInputSchema,
  presenceStateSchema,
} from '@roadside/contracts';

import type { AppContext } from '../../context.js';
import { AppError } from '../../errors.js';
import { rooms } from '../../infra/publisher.js';
import {
  getPresence,
  goOffline,
  goOnline,
  ingestLocation,
  listOnlineMechanics,
} from '../../modules/presence/presence.js';
import { authorizeUser } from '../guard.js';

export function presenceRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const deps = { db: ctx.db.db, redis: ctx.redis, logger: ctx.logger };
  const tags = ['presence'];

  r.get(
    '/v1/mechanic/presence',
    { schema: { tags, response: { 200: presenceStateSchema } } },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'mechanic:presence');
      return getPresence(deps, principal.userId);
    },
  );

  r.post(
    '/v1/mechanic/presence',
    { schema: { tags, body: presenceInputSchema, response: { 200: presenceStateSchema } } },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'mechanic:presence');
      return request.body.online
        ? goOnline(deps, principal.userId, request.body.fix)
        : goOffline(deps, principal.userId);
    },
  );

  // REST fallback for when the socket is down; the socket handler (Phase 5) calls the same function.
  r.post(
    '/v1/mechanic/location',
    { schema: { tags, body: locationFixSchema, response: { 200: locationAckSchema } } },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'mechanic:presence');
      return ingestLocation(deps, principal.userId, request.body, {
        onShared: (bookingId, fix, at) =>
          ctx.publisher.toRoom(rooms.booking(bookingId), 'booking:location', {
            bookingId,
            lat: fix.lat,
            lng: fix.lng,
            heading: fix.heading ?? null,
            at: new Date(at).toISOString(),
          }),
      });
    },
  );

  r.get(
    '/v1/admin/live/mechanics',
    { schema: { tags: ['admin'], response: { 200: z.array(liveMechanicSchema) } } },
    async (request) => {
      await authorizeUser(app, request, 'admin:dashboard');
      return listOnlineMechanics(deps);
    },
  );

  // Cloud Scheduler entry point (ADR-0016), called through the Worker with X-Cron-Secret.
  // (OIDC wouldn't survive the proxy's Host rewrite, so a shared secret it is; docs/deployment.md §8.)
  r.post('/internal/cron/daily', { schema: { hide: true } }, async (request, reply) => {
    const presented = request.headers['x-cron-secret'];
    const secret = ctx.env.CRON_SECRET;
    const ok =
      typeof presented === 'string' &&
      secret !== undefined &&
      presented.length === secret.length &&
      timingSafeEqual(Buffer.from(presented), Buffer.from(secret));
    if (!ok) throw new AppError('FORBIDDEN', 'Not allowed');
    await ctx.jobs.enqueue(
      'maintenance.daily',
      {},
      { singletonKey: new Date().toISOString().slice(0, 10) },
    );
    return reply.status(202).send({ queued: true });
  });
}
