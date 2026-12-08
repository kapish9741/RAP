import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { assertCan } from '@roadside/auth';
import { localeSchema } from '@roadside/contracts';

import type { AppContext } from '../../context.js';
import { AppError } from '../../errors.js';
import { subscribe, unsubscribe } from '../../modules/push/push.js';

const subscriptionSchema = z.object({
  endpoint: z.url().startsWith('https://'),
  keys: z.object({ p256dh: z.string().min(40).max(200), auth: z.string().min(16).max(50) }),
  locale: localeSchema.default('en'),
});

export function pushRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['push'];

  r.get(
    '/v1/push/public-key',
    { schema: { tags, response: { 200: z.object({ publicKey: z.string().nullable() }) } } },
    () => ({
      publicKey: ctx.push?.publicKey ?? null,
    }),
  );

  // Registered users and guests (for their one request) can receive push (ADR-0008).
  r.post(
    '/v1/push/subscriptions',
    {
      schema: { tags, body: subscriptionSchema },
      config: { rateLimit: { max: 20, timeWindow: '10 minutes' } },
    },
    async (request, reply) => {
      const resolved = await app.principalOf(request);
      if (!resolved) throw new AppError('UNAUTHENTICATED', 'Sign in or use your request link');
      assertCan(resolved.principal, 'push:subscribe');
      await subscribe(ctx.db.db, resolved.principal, {
        endpoint: request.body.endpoint,
        p256dh: request.body.keys.p256dh,
        auth: request.body.keys.auth,
        locale: request.body.locale,
        userAgent: request.headers['user-agent'],
      });
      return reply.status(204).send();
    },
  );

  r.delete(
    '/v1/push/subscriptions',
    { schema: { tags, body: z.object({ endpoint: z.url() }) } },
    async (request, reply) => {
      const resolved = await app.principalOf(request);
      if (!resolved) throw new AppError('UNAUTHENTICATED', 'Sign in or use your request link');
      await unsubscribe(ctx.db.db, request.body.endpoint);
      return reply.status(204).send();
    },
  );
}
