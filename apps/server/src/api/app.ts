import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';

import { newId } from '@roadside/database';

import type { AppContext } from '../context.js';
import { swaggerEnabled } from '../env.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { registerPrincipal } from './plugins/principal.js';
import { registerSecurity } from './plugins/security.js';
import { authRoutes } from './routes/auth.routes.js';
import { healthRoutes } from './routes/health.routes.js';
import { adminMechanicRoutes } from './routes/admin-mechanics.routes.js';
import { adminOpsRoutes } from './routes/admin-ops.routes.js';
import { customerRoutes } from './routes/customer.routes.js';
import { dispatchRoutes } from './routes/dispatch.routes.js';
import { mechanicRoutes } from './routes/mechanic.routes.js';
import { meRoutes } from './routes/me.routes.js';
import { moneyRoutes } from './routes/money.routes.js';
import { presenceRoutes } from './routes/presence.routes.js';
import { pushRoutes } from './routes/push.routes.js';
import { simulatorRoutes } from './routes/simulator.routes.js';
import { forceOffline } from '../modules/presence/presence.js';

export async function buildApiApp(ctx: AppContext): Promise<FastifyInstance> {
  const app = Fastify({
    // tsc needs this widening to keep the instance on Fastify's default logger generic;
    // the lint rule's type view disagrees, so it is silenced here.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
    loggerInstance: ctx.logger as FastifyBaseLogger,
    genReqId: () => newId(),
    requestIdHeader: false,
    bodyLimit: 1024 * 1024,
    // Cloud Run sits behind Google's front end (and our Worker); the socket address is not the client.
    trustProxy: ctx.env.APP_ENV !== 'local' && ctx.env.APP_ENV !== 'test',
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.addHook('onSend', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  registerErrorHandler(app);
  registerSecurity(app, {
    origins: ctx.origins,
    originAuthSecret: ctx.env.ORIGIN_AUTH_SECRET,
    clientIpHeader: ctx.env.CLIENT_IP_HEADER,
  });
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: ctx.origins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['content-type', 'authorization', 'x-requested-with', 'idempotency-key'],
    exposedHeaders: ['x-request-id'],
    maxAge: 600,
  });
  // Only routes that opt in are limited, so ordinary reads cost no Redis commands (ADR-0004).
  await app.register(rateLimit, {
    global: false,
    redis: ctx.redis,
    nameSpace: 'rl:',
    keyGenerator: (request) => request.clientIp,
  });

  // Uploads are read into memory with a per-route byte limit (see api/guard.ts).
  await app.register(multipart, { limits: { files: 1, fields: 5, fileSize: 10 * 1024 * 1024 } });

  if (swaggerEnabled(ctx.env)) {
    await app.register(swagger, {
      openapi: { info: { title: 'Roadside API', version: '0.1.0' } },
      transform: jsonSchemaTransform,
    });
    await app.register(swaggerUi, { routePrefix: '/docs' });
  }

  registerPrincipal(app, ctx);
  healthRoutes(app, ctx);
  authRoutes(app, ctx);
  meRoutes(app, ctx);
  customerRoutes(app, ctx);
  mechanicRoutes(app, ctx);
  adminMechanicRoutes(app, ctx, {
    // A suspended mechanic is taken offline immediately so they can't receive offers.
    onSuspended: (mechanicId) =>
      forceOffline(
        { db: ctx.db.db, redis: ctx.redis, logger: ctx.logger },
        mechanicId,
        'SUSPENDED',
      ),
  });
  presenceRoutes(app, ctx);
  dispatchRoutes(app, ctx);
  pushRoutes(app, ctx);
  simulatorRoutes(app, ctx);
  moneyRoutes(app, ctx);
  adminOpsRoutes(app, ctx);
  return app;
}
