import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AppContext } from '../../context.js';
import { simulatorStatus, startSimulator, stopSimulator } from '../../modules/simulator/control.js';
import { authorizeUser } from '../guard.js';

const statusSchema = z.object({
  running: z.boolean(),
  startedAt: z.string().nullable(),
  stopsAt: z.string().nullable(),
  requestsCreated: z.number().int(),
  bots: z.array(z.object({ name: z.string(), state: z.string(), jobsCompleted: z.number().int() })),
  available: z.boolean().optional(),
});

const startSchema = z.object({
  bots: z.number().int().min(1).max(30).default(6),
  durationMinutes: z.number().int().min(1).max(120).default(30),
  customersEverySeconds: z.number().int().min(0).max(3600).default(0),
  acceptProbability: z.number().min(0).max(1).default(0.8),
});

/** Demo simulator controls for admins (architecture §13). Disabled in production. */
export function simulatorRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['admin'];

  r.get(
    '/v1/admin/simulator',
    { schema: { tags, response: { 200: statusSchema } } },
    async (request) => {
      await authorizeUser(app, request, 'simulator:control');
      return simulatorStatus(ctx);
    },
  );

  r.post(
    '/v1/admin/simulator/start',
    { schema: { tags, body: startSchema, response: { 200: statusSchema } } },
    async (request) => {
      const { principal, meta } = await authorizeUser(app, request, 'simulator:control');
      const b = request.body;
      return startSimulator(
        ctx,
        principal,
        {
          bots: b.bots,
          durationS: b.durationMinutes * 60,
          customersEveryS: b.customersEverySeconds,
          behaviour: { acceptProbability: b.acceptProbability },
        },
        meta,
      );
    },
  );

  r.post(
    '/v1/admin/simulator/stop',
    { schema: { tags, response: { 200: statusSchema } } },
    async (request) => {
      const { principal, meta } = await authorizeUser(app, request, 'simulator:control');
      return stopSimulator(ctx, principal, meta);
    },
  );
}
