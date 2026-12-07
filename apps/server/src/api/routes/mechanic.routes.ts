import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  availabilityInputSchema,
  documentKindSchema,
  mechanicCapabilitiesInputSchema,
  mechanicIdentityInputSchema,
  mechanicOperationalInputSchema,
  mechanicProfileSchema,
  referenceDataSchema,
} from '@roadside/contracts';

import type { AppContext } from '../../context.js';
import { loadReferenceData } from '../../modules/catalog/reference.js';
import {
  MAX_DOCUMENT_BYTES,
  MAX_PHOTO_BYTES,
  deleteDocument,
  getOwnProfile,
  setAvailability,
  setCapabilities,
  startOnboarding,
  submitForVerification,
  updateIdentity,
  updateOperational,
  uploadDocument,
  uploadPhoto,
} from '../../modules/mechanics/onboarding.js';
import { authorizeUser, readUpload } from '../guard.js';

export function mechanicRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['mechanic'];
  const deps = { db: ctx.db.db, storage: ctx.storage };
  const profile = { 200: mechanicProfileSchema };

  r.get(
    '/v1/reference/capabilities',
    { schema: { tags: ['reference'], response: { 200: referenceDataSchema } } },
    async (_request, reply) => {
      reply.header('cache-control', 'public, max-age=300');
      return loadReferenceData(ctx.db.db);
    },
  );

  r.post('/v1/mechanic/onboarding', { schema: { tags, response: profile } }, async (request) => {
    const { principal, user, meta } = await authorizeUser(app, request, 'mechanic:onboard');
    return startOnboarding(deps, principal, user, meta);
  });

  r.get('/v1/mechanic/profile', { schema: { tags, response: profile } }, async (request) => {
    const { principal } = await authorizeUser(app, request, 'mechanic:profile_manage');
    return getOwnProfile(deps, principal.userId);
  });

  r.put(
    '/v1/mechanic/profile/identity',
    { schema: { tags, body: mechanicIdentityInputSchema, response: profile } },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'mechanic:profile_manage');
      return updateIdentity(deps, principal.userId, request.body);
    },
  );

  r.put(
    '/v1/mechanic/profile/operational',
    { schema: { tags, body: mechanicOperationalInputSchema, response: profile } },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'mechanic:profile_manage');
      return updateOperational(deps, principal.userId, request.body);
    },
  );

  r.put(
    '/v1/mechanic/profile/capabilities',
    { schema: { tags, body: mechanicCapabilitiesInputSchema, response: profile } },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'mechanic:profile_manage');
      return setCapabilities(deps, principal.userId, request.body);
    },
  );

  r.put(
    '/v1/mechanic/profile/availability',
    { schema: { tags, body: availabilityInputSchema, response: profile } },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'mechanic:profile_manage');
      return setAvailability(deps, principal.userId, request.body.slots);
    },
  );

  r.post(
    '/v1/mechanic/documents',
    {
      schema: { tags, querystring: z.object({ kind: documentKindSchema }), response: profile },
      config: { rateLimit: { max: 20, timeWindow: '10 minutes' } },
    },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'mechanic:profile_manage');
      const bytes = await readUpload(request, MAX_DOCUMENT_BYTES);
      return uploadDocument(deps, principal.userId, request.query.kind, bytes);
    },
  );

  r.delete(
    '/v1/mechanic/documents/:id',
    { schema: { tags, params: z.object({ id: z.uuid() }), response: profile } },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'mechanic:profile_manage');
      return deleteDocument(deps, principal.userId, request.params.id);
    },
  );

  r.post(
    '/v1/mechanic/photo',
    {
      schema: { tags, response: profile },
      config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    },
    async (request) => {
      const { principal } = await authorizeUser(app, request, 'mechanic:profile_manage');
      return uploadPhoto(deps, principal.userId, await readUpload(request, MAX_PHOTO_BYTES));
    },
  );

  r.post('/v1/mechanic/submit', { schema: { tags, response: profile } }, async (request) => {
    const { principal, meta } = await authorizeUser(app, request, 'mechanic:profile_manage');
    return submitForVerification(deps, principal, meta);
  });
}
