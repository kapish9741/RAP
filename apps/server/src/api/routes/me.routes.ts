import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

import { z } from 'zod';

import { apiErrorSchema, localeSchema, meSchema, roleSchema } from '@roadside/contracts';
import { eq, schema } from '@roadside/database';

import type { AppContext } from '../../context.js';

import { requireUser } from '../plugins/principal.js';

export function meRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.withTypeProvider<ZodTypeProvider>().get(
    '/v1/me',
    {
      schema: {
        tags: ['identity'],
        summary: 'The signed-in user',
        response: { 200: meSchema, 401: apiErrorSchema },
      },
    },
    async (request) => {
      const user = await requireUser(app, request);
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        role: roleSchema.parse(user.role),
        preferredLocale: localeSchema.parse(user.preferredLocale),
      };
    },
  );

  // Any signed-in user may change their own UI language (also used for their emails).
  app.withTypeProvider<ZodTypeProvider>().patch(
    '/v1/me',
    {
      schema: {
        tags: ['identity'],
        body: z.object({ preferredLocale: localeSchema }),
        response: { 204: z.null(), 401: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const user = await requireUser(app, request);
      await ctx.db.db
        .update(schema.users)
        .set({ preferredLocale: request.body.preferredLocale })
        .where(eq(schema.users.id, user.id));
      return reply.status(204).send(null);
    },
  );
}
