import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { assertCan, type Principal } from '@roadside/auth';
import {
  bookingCustomerViewSchema,
  bookingMechanicViewSchema,
  cancelInputSchema,
  createRequestResponseSchema,
  createRequestSchema,
  estimateInputSchema,
  offerViewSchema,
  pinInputSchema,
  priceEstimateSchema,
  rejectOfferSchema,
  requestViewSchema,
  serviceCategorySchema,
  transitionInputSchema,
} from '@roadside/contracts';

import { eq, schema } from '@roadside/database';

import type { AppContext } from '../../context.js';
import { AppError } from '../../errors.js';
import {
  activeBookingForMechanic,
  bookingViewFor,
  cancelByCustomer,
  cancelByMechanic,
  enterPin,
  mechanicTransition,
} from '../../modules/bookings/bookings.js';
import { listCategories } from '../../modules/catalog/categories.js';
import { dispatchDeps } from '../../modules/dispatch/deps.js';
import { acceptOffer, listPendingOffers, rejectOffer } from '../../modules/dispatch/offers.js';
import {
  activeRequestFor,
  cancelRequest,
  createRequest,
  estimate,
  loadRequestFor,
  requestView,
  retryRequest,
} from '../../modules/requests/requests.js';
import { authorizeUser } from '../guard.js';
import { idempotent } from '../idempotency.js';

export function dispatchRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const deps = dispatchDeps(ctx);
  const id = z.object({ id: z.uuid() });

  /** Any principal (guest token or session) that holds the given action. */
  async function principalWith(
    request: FastifyRequest,
    action: Parameters<typeof assertCan>[1],
  ): Promise<Principal> {
    const resolved = await app.principalOf(request);
    if (!resolved) throw new AppError('UNAUTHENTICATED', 'Sign in or use your request link');
    assertCan(resolved.principal, action);
    return resolved.principal;
  }

  r.get(
    '/v1/catalog/categories',
    { schema: { tags: ['catalog'], response: { 200: z.array(serviceCategorySchema) } } },
    async (_request, reply) => {
      reply.header('cache-control', 'public, max-age=300');
      return listCategories(ctx.db.db);
    },
  );

  r.post(
    '/v1/pricing/estimate',
    {
      schema: {
        tags: ['catalog'],
        body: estimateInputSchema,
        response: { 200: priceEstimateSchema },
      },
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (request) => estimate(deps, request.body),
  );

  // Guests may create requests without an account (product overview §1).
  r.post(
    '/v1/service-requests',
    {
      schema: {
        tags: ['requests'],
        body: createRequestSchema,
        response: { 201: createRequestResponseSchema },
      },
      config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    },
    async (request, reply) => {
      const resolved = await app.principalOf(request);
      const user = resolved?.principal.kind === 'user' ? resolved : null;
      if (resolved && !user) throw new AppError('FORBIDDEN', 'You already have an active request');
      if (user) assertCan(user.principal, 'request:create');
      const priced = await estimate(deps, request.body);
      return idempotent(ctx.db.db, request, reply, user?.principal ?? null, async (tx) => {
        // The saved phone lives on the user row, not in the session, so read it fresh.
        const [saved] = user?.user
          ? await tx
              .select({ phoneE164: schema.users.phoneE164 })
              .from(schema.users)
              .where(eq(schema.users.id, user.user.id))
          : [];
        const caller = user?.user
          ? {
              kind: 'user' as const,
              userId: user.user.id,
              name: user.user.name,
              phoneE164: saved?.phoneE164 ?? null,
            }
          : { kind: 'anonymous' as const };
        const { request: row, guestToken } = await createRequest(
          deps,
          tx,
          caller,
          request.body,
          priced,
        );
        return {
          status: 201,
          body: { request: await requestView({ ...deps, db: tx }, row), guestToken },
        };
      });
    },
  );

  r.get(
    '/v1/service-requests/active',
    {
      schema: {
        tags: ['requests'],
        response: { 200: z.object({ request: requestViewSchema.nullable() }) },
      },
    },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'request:read');
      return { request: await activeRequestFor(deps, principal.userId) };
    },
  );

  r.get(
    '/v1/service-requests/:id',
    { schema: { tags: ['requests'], params: id, response: { 200: requestViewSchema } } },
    async (request) => {
      const principal = await principalWith(request, 'request:read');
      return requestView(deps, await loadRequestFor(ctx.db.db, principal, request.params.id));
    },
  );

  r.post(
    '/v1/service-requests/:id/cancel',
    {
      schema: {
        tags: ['requests'],
        params: id,
        body: cancelInputSchema.partial(),
        response: { 200: requestViewSchema },
      },
    },
    async (request, reply) => {
      const principal = await principalWith(request, 'request:cancel');
      return idempotent(ctx.db.db, request, reply, principal, async () => {
        await cancelRequest(deps, principal, request.params.id, request.body.reason ?? null);
        return {
          status: 200,
          body: await requestView(
            deps,
            await loadRequestFor(ctx.db.db, principal, request.params.id),
          ),
        };
      });
    },
  );

  r.post(
    '/v1/service-requests/:id/retry',
    { schema: { tags: ['requests'], params: id, response: { 200: requestViewSchema } } },
    async (request, reply) => {
      const principal = await principalWith(request, 'request:read');
      return idempotent(ctx.db.db, request, reply, principal, async () => {
        await retryRequest(deps, principal, request.params.id);
        return {
          status: 200,
          body: await requestView(
            deps,
            await loadRequestFor(ctx.db.db, principal, request.params.id),
          ),
        };
      });
    },
  );

  r.get(
    '/v1/mechanic/offers',
    { schema: { tags: ['offers'], response: { 200: z.array(offerViewSchema) } } },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'offer:respond');
      return listPendingOffers(deps, principal.userId);
    },
  );

  r.post(
    '/v1/offers/:id/accept',
    { schema: { tags: ['offers'], params: id, response: { 200: bookingMechanicViewSchema } } },
    async (request, reply) => {
      const { principal } = await authorizeUser(app, request, 'offer:respond');
      // The accept transaction is separate from the key's: its outcome (win or 409) is what gets stored.
      return idempotent(ctx.db.db, request, reply, principal, async () => ({
        status: 200,
        body: await acceptOffer(deps, principal, request.params.id),
      }));
    },
  );

  r.post(
    '/v1/offers/:id/reject',
    { schema: { tags: ['offers'], params: id, body: rejectOfferSchema } },
    async (request, reply) => {
      const { principal } = await authorizeUser(app, request, 'offer:respond');
      return idempotent(ctx.db.db, request, reply, principal, async () => {
        await rejectOffer(deps, principal, request.params.id, request.body.reason ?? null);
        return { status: 200, body: { ok: true } };
      });
    },
  );

  r.get(
    '/v1/mechanic/bookings/active',
    {
      schema: {
        tags: ['bookings'],
        response: { 200: z.object({ booking: bookingMechanicViewSchema.nullable() }) },
      },
    },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'booking:transition');
      return { booking: await activeBookingForMechanic(deps, principal.userId) };
    },
  );

  r.get(
    '/v1/bookings/:id',
    {
      schema: {
        tags: ['bookings'],
        params: id,
        response: {
          200: z.union([
            bookingCustomerViewSchema.extend({ role: z.literal('CUSTOMER') }),
            bookingMechanicViewSchema.extend({ role: z.enum(['MECHANIC', 'ADMIN']) }),
          ]),
        },
      },
    },
    async (request) => {
      const principal = await principalWith(request, 'booking:read');
      const { relation, view } = await bookingViewFor(deps, principal, request.params.id);
      return relation === 'CUSTOMER' ? { ...view, role: relation } : { ...view, role: relation };
    },
  );

  r.post(
    '/v1/bookings/:id/transitions',
    {
      schema: {
        tags: ['bookings'],
        params: id,
        body: transitionInputSchema,
        response: { 200: bookingMechanicViewSchema },
      },
    },
    async (request, reply) => {
      const { principal } = await authorizeUser(app, request, 'booking:transition');
      return idempotent(ctx.db.db, request, reply, principal, async () => ({
        status: 200,
        body: await mechanicTransition(deps, principal, request.params.id, request.body.event),
      }));
    },
  );

  r.post(
    '/v1/bookings/:id/pin',
    {
      schema: {
        tags: ['bookings'],
        params: id,
        body: pinInputSchema,
        response: { 200: bookingMechanicViewSchema },
      },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (request) => {
      // Not idempotency-wrapped: a wrong PIN must count every time it is sent.
      const { principal } = await authorizeUser(app, request, 'booking:transition');
      return enterPin(deps, principal, request.params.id, request.body.pin);
    },
  );

  r.post(
    '/v1/bookings/:id/cancel',
    { schema: { tags: ['bookings'], params: id, body: cancelInputSchema } },
    async (request, reply) => {
      const principal = await principalWith(request, 'booking:cancel');
      return idempotent<unknown>(ctx.db.db, request, reply, principal, async () => {
        const { relation } = await bookingViewFor(deps, principal, request.params.id);
        if (relation === 'MECHANIC' && principal.kind === 'user') {
          await cancelByMechanic(deps, principal, request.params.id, request.body.reason);
          return { status: 200, body: { ok: true } };
        }
        return {
          status: 200,
          body: await cancelByCustomer(deps, principal, request.params.id, request.body.reason),
        };
      });
    },
  );
}
