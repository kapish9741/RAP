import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  customerProfileSchema,
  updateCustomerProfileSchema,
  vehicleInputSchema,
  vehicleSchema,
} from '@roadside/contracts';

import type { AppContext } from '../../context.js';
import {
  createVehicle,
  deleteVehicle,
  getCustomerProfile,
  listVehicles,
  updateCustomerProfile,
  updateVehicle,
} from '../../modules/customers/customers.js';
import { authorizeUser } from '../guard.js';

export function customerRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['customer'];
  const idParams = z.object({ id: z.uuid() });

  r.get(
    '/v1/customer/profile',
    { schema: { tags, response: { 200: customerProfileSchema } } },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'customer:profile_manage');
      return getCustomerProfile(ctx.db.db, principal.userId);
    },
  );

  r.patch(
    '/v1/customer/profile',
    {
      schema: { tags, body: updateCustomerProfileSchema, response: { 200: customerProfileSchema } },
    },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'customer:profile_manage');
      return updateCustomerProfile(ctx.db.db, principal.userId, request.body);
    },
  );

  r.get(
    '/v1/customer/vehicles',
    { schema: { tags, response: { 200: z.array(vehicleSchema) } } },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'vehicle:manage');
      return listVehicles(ctx.db.db, principal.userId);
    },
  );

  r.post(
    '/v1/customer/vehicles',
    { schema: { tags, body: vehicleInputSchema, response: { 201: vehicleSchema } } },
    async (request, reply) => {
      const { principal } = await authorizeUser(app, request, 'vehicle:manage');
      return reply.status(201).send(await createVehicle(ctx.db.db, principal.userId, request.body));
    },
  );

  r.put(
    '/v1/customer/vehicles/:id',
    {
      schema: {
        tags,
        params: idParams,
        body: vehicleInputSchema,
        response: { 200: vehicleSchema },
      },
    },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'vehicle:manage');
      return updateVehicle(ctx.db.db, principal.userId, request.params.id, request.body);
    },
  );

  r.delete(
    '/v1/customer/vehicles/:id',
    { schema: { tags, params: idParams } },
    async (request, reply) => {
      const { principal } = await authorizeUser(app, request, 'vehicle:manage');
      await deleteVehicle(ctx.db.db, principal.userId, request.params.id);
      return reply.status(204).send();
    },
  );
}
