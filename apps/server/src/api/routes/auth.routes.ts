import type { FastifyInstance } from 'fastify';

import { AUTH_BASE_PATH } from '@roadside/auth';

import type { AppContext } from '../../context.js';
import { toFetchHeaders } from '../../modules/identity/principal.js';

/** Forwards /v1/auth/* to Better Auth, converting between Fastify and the Fetch API. */
export function authRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.route({
    method: ['GET', 'POST'],
    url: `${AUTH_BASE_PATH}/*`,
    schema: { hide: true },
    config: { rateLimit: { max: ctx.env.AUTH_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } },
    async handler(request, reply) {
      const url = new URL(request.url, ctx.env.API_PUBLIC_URL);
      const headers = toFetchHeaders(request.headers);
      // Better Auth reads the client IP from this header when CLIENT_IP_HEADER is configured.
      if (ctx.env.CLIENT_IP_HEADER) headers.set(ctx.env.CLIENT_IP_HEADER, request.clientIp);

      const response = await ctx.auth.handler(
        new Request(url, {
          method: request.method,
          headers,
          ...(request.body !== undefined ? { body: JSON.stringify(request.body) } : {}),
        }),
      );

      reply.status(response.status);
      response.headers.forEach((value, key) => {
        if (key !== 'set-cookie') reply.header(key, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length > 0) reply.header('set-cookie', cookies);
      return reply.send(response.body ? await response.text() : null);
    },
  });
}
