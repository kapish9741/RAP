import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { assertCan, type Action, type Principal } from '@roadside/auth';
import {
  complaintInputSchema,
  complaintViewSchema,
  ledgerViewSchema,
  pricingRuleInputSchema,
  pricingRuleViewSchema,
  recordPaymentSchema,
  resolveComplaintSchema,
  respondQuoteSchema,
  reviewInputSchema,
  settlementInputSchema,
  submitQuoteSchema,
} from '@roadside/contracts';

import type { AppContext } from '../../context.js';
import { AppError } from '../../errors.js';
import { dispatchDeps } from '../../modules/dispatch/deps.js';
import {
  createComplaint,
  createReview,
  listComplaints,
  resolveComplaint,
} from '../../modules/money/feedback.js';
import {
  addLedgerEntry,
  ledgerForMechanic,
  livePricingRules,
  mechanicIdForUser,
  newPricingVersion,
} from '../../modules/money/ledger.js';
import {
  confirmPayment,
  disputePayment,
  recordPayment,
  resolvePaymentDispute,
} from '../../modules/money/payments.js';
import { respondToQuote, submitQuote, withdrawQuote } from '../../modules/money/quotes.js';
import { authorizeUser } from '../guard.js';
import { idempotent } from '../idempotency.js';

const ok = { status: 200, body: { ok: true } };

export function moneyRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const deps = dispatchDeps(ctx);
  const db = ctx.db.db;
  const id = z.object({ id: z.uuid() });
  const tags = ['money'];

  async function anyPrincipal(request: FastifyRequest, action: Action): Promise<Principal> {
    const resolved = await app.principalOf(request);
    if (!resolved) throw new AppError('UNAUTHENTICATED', 'Sign in or use your request link');
    assertCan(resolved.principal, action);
    return resolved.principal;
  }

  r.post(
    '/v1/bookings/:id/quotes',
    { schema: { tags, params: id, body: submitQuoteSchema } },
    async (request, reply) => {
      const { principal } = await authorizeUser(app, request, 'quote:submit');
      return idempotent(db, request, reply, principal, async () => {
        await submitQuote(deps, principal, request.params.id, request.body);
        return ok;
      });
    },
  );

  r.post(
    '/v1/quotes/:id/respond',
    { schema: { tags, params: id, body: respondQuoteSchema } },
    async (request, reply) => {
      const principal = await anyPrincipal(request, 'quote:respond');
      return idempotent(db, request, reply, principal, async () => {
        await respondToQuote(deps, principal, request.params.id, request.body);
        return ok;
      });
    },
  );

  r.post('/v1/quotes/:id/withdraw', { schema: { tags, params: id } }, async (request, reply) => {
    const { principal } = await authorizeUser(app, request, 'quote:submit');
    return idempotent(db, request, reply, principal, async () => {
      await withdrawQuote(deps, principal, request.params.id);
      return ok;
    });
  });

  r.post(
    '/v1/bookings/:id/payment/record',
    { schema: { tags, params: id, body: recordPaymentSchema } },
    async (request, reply) => {
      const { principal } = await authorizeUser(app, request, 'payment:record');
      return idempotent(db, request, reply, principal, async () => {
        await recordPayment(deps, principal, request.params.id, request.body);
        return ok;
      });
    },
  );

  r.post(
    '/v1/bookings/:id/payment/confirm',
    { schema: { tags, params: id } },
    async (request, reply) => {
      const principal = await anyPrincipal(request, 'payment:confirm');
      return idempotent(db, request, reply, principal, async () => {
        await confirmPayment(deps, principal, request.params.id);
        return ok;
      });
    },
  );

  r.post(
    '/v1/bookings/:id/payment/dispute',
    { schema: { tags, params: id, body: z.object({ reason: z.string().trim().min(5).max(500) }) } },
    async (request, reply) => {
      const principal = await anyPrincipal(request, 'payment:dispute');
      return idempotent(db, request, reply, principal, async () => {
        await disputePayment(deps, principal, request.params.id, request.body.reason);
        return ok;
      });
    },
  );

  r.post(
    '/v1/bookings/:id/review',
    { schema: { tags, params: id, body: reviewInputSchema } },
    async (request, reply) => {
      const principal = await anyPrincipal(request, 'review:create');
      await createReview(db, principal, request.params.id, request.body);
      return reply.status(201).send({ ok: true });
    },
  );

  r.post(
    '/v1/bookings/:id/complaints',
    {
      schema: {
        tags,
        params: id,
        body: complaintInputSchema,
        response: { 201: complaintViewSchema },
      },
      config: { rateLimit: { max: 5, timeWindow: '10 minutes' } },
    },
    async (request, reply) => {
      const principal = await anyPrincipal(request, 'complaint:create');
      return reply
        .status(201)
        .send(
          await createComplaint(
            { db, publisher: ctx.publisher },
            principal,
            request.params.id,
            request.body,
          ),
        );
    },
  );

  r.get(
    '/v1/mechanic/ledger',
    { schema: { tags, response: { 200: ledgerViewSchema } } },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'ledger:read_own');
      return ledgerForMechanic(db, await mechanicIdForUser(db, principal.userId));
    },
  );

  // ---- admin ----
  r.get(
    '/v1/admin/complaints',
    {
      schema: {
        tags: ['admin'],
        querystring: z.object({
          status: z.enum(['OPEN', 'IN_REVIEW', 'RESOLVED', 'REJECTED']).optional(),
        }),
        response: { 200: z.array(complaintViewSchema) },
      },
    },
    async (request) => {
      await authorizeUser(app, request, 'complaint:resolve');
      return listComplaints(db, request.query.status);
    },
  );

  r.post(
    '/v1/admin/complaints/:id',
    { schema: { tags: ['admin'], params: id, body: resolveComplaintSchema } },
    async (request) => {
      const { principal, meta } = await authorizeUser(app, request, 'complaint:resolve');
      await resolveComplaint(db, principal, request.params.id, request.body, meta);
      return { ok: true };
    },
  );

  r.post(
    '/v1/admin/bookings/:id/payment/resolve',
    {
      schema: {
        tags: ['admin'],
        params: id,
        body: z.object({
          action: z.enum(['SETTLE', 'RESET']),
          amountPaise: z.number().int().nonnegative().optional(),
          note: z.string().trim().min(3).max(500),
        }),
      },
    },
    async (request, reply) => {
      const { principal, meta } = await authorizeUser(app, request, 'ledger:settle');
      return idempotent(db, request, reply, principal, async () => {
        await resolvePaymentDispute(deps, principal, request.params.id, request.body, meta);
        return ok;
      });
    },
  );

  r.get(
    '/v1/admin/mechanics/:id/ledger',
    { schema: { tags: ['admin'], params: id, response: { 200: ledgerViewSchema } } },
    async (request) => {
      await authorizeUser(app, request, 'ledger:settle');
      return ledgerForMechanic(db, request.params.id);
    },
  );

  r.post(
    '/v1/admin/mechanics/:id/ledger',
    { schema: { tags: ['admin'], params: id, body: settlementInputSchema } },
    async (request, reply) => {
      const { principal, meta } = await authorizeUser(app, request, 'ledger:settle');
      return idempotent(db, request, reply, principal, async () => {
        await addLedgerEntry(db, principal, request.params.id, request.body, meta);
        return ok;
      });
    },
  );

  r.get(
    '/v1/admin/pricing',
    { schema: { tags: ['admin'], response: { 200: z.array(pricingRuleViewSchema) } } },
    async (request) => {
      await authorizeUser(app, request, 'pricing:edit');
      return livePricingRules(db);
    },
  );

  r.post(
    '/v1/admin/pricing/:id',
    { schema: { tags: ['admin'], params: id, body: pricingRuleInputSchema } },
    async (request, reply) => {
      const { principal, meta } = await authorizeUser(app, request, 'pricing:edit');
      return idempotent(db, request, reply, principal, async () => {
        await newPricingVersion(db, principal, request.params.id, request.body, meta);
        return ok;
      });
    },
  );
}
