import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  adminBookingRowSchema,
  adminCancelSchema,
  adminEventSchema,
  adminRequestRowSchema,
  eligibleMechanicSchema,
  manualAssignSchema,
  overviewSchema,
} from '@roadside/contracts';

import type { AppContext } from '../../context.js';
import {
  adminCancelBooking,
  bookingTimeline,
  eligibleMechanics,
  listBookings,
  manualAssign,
  overview,
  requestsNeedingHelp,
} from '../../modules/admin/ops.js';
import { dispatchDeps } from '../../modules/dispatch/deps.js';
import { authorizeUser } from '../guard.js';
import { idempotent } from '../idempotency.js';

export function adminOpsRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const deps = dispatchDeps(ctx);
  const tags = ['admin'];
  const id = z.object({ id: z.uuid() });

  r.get(
    '/v1/admin/overview',
    {
      schema: {
        tags,
        querystring: z.object({ simulated: z.stringbool().default(false) }),
        response: { 200: overviewSchema },
      },
    },
    async (request) => {
      await authorizeUser(app, request, 'admin:dashboard');
      // Demo data never counts in production, whatever the query says.
      return overview(ctx.db.db, request.query.simulated && ctx.env.APP_ENV !== 'production');
    },
  );

  r.get(
    '/v1/admin/bookings',
    {
      schema: {
        tags,
        querystring: z.object({
          status: z.string().max(30).optional(),
          before: z.uuid().optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
        }),
        response: { 200: z.array(adminBookingRowSchema) },
      },
    },
    async (request) => {
      await authorizeUser(app, request, 'booking:read');
      return listBookings(ctx.db.db, request.query);
    },
  );

  r.get(
    '/v1/admin/bookings/:id/timeline',
    { schema: { tags, params: id, response: { 200: z.array(adminEventSchema) } } },
    async (request) => {
      const { principal, meta } = await authorizeUser(app, request, 'booking:read');
      return bookingTimeline(ctx.db.db, principal, request.params.id, meta);
    },
  );

  r.get(
    '/v1/admin/requests',
    { schema: { tags, response: { 200: z.array(adminRequestRowSchema) } } },
    async (request) => {
      await authorizeUser(app, request, 'booking:assign_manual');
      return requestsNeedingHelp(ctx.db.db);
    },
  );

  r.get(
    '/v1/admin/requests/:id/eligible',
    { schema: { tags, params: id, response: { 200: z.array(eligibleMechanicSchema) } } },
    async (request) => {
      await authorizeUser(app, request, 'booking:assign_manual');
      return eligibleMechanics(deps, request.params.id);
    },
  );

  r.post(
    '/v1/admin/requests/:id/assign',
    { schema: { tags, params: id, body: manualAssignSchema } },
    async (request, reply) => {
      const { principal, meta } = await authorizeUser(app, request, 'booking:assign_manual');
      return idempotent(ctx.db.db, request, reply, principal, async () => ({
        status: 200,
        body: {
          bookingId: await manualAssign(deps, principal, request.params.id, request.body, meta),
        },
      }));
    },
  );

  r.post(
    '/v1/admin/bookings/:id/cancel',
    { schema: { tags, params: id, body: adminCancelSchema } },
    async (request, reply) => {
      const { principal, meta } = await authorizeUser(app, request, 'booking:cancel_admin');
      return idempotent(ctx.db.db, request, reply, principal, async () => {
        await adminCancelBooking(deps, principal, request.params.id, request.body, meta);
        return { status: 200, body: { ok: true } };
      });
    },
  );
}
