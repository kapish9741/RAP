import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

import { apiErrorSchema, localeSchema, meSchema, roleSchema } from '@roadside/contracts';

import { requireUser } from '../plugins/principal.js';

export function meRoutes(app: FastifyInstance): void {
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
}
