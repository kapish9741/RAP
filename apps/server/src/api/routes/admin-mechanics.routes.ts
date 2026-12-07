import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  adminMechanicDetailSchema,
  auditLogEntrySchema,
  pageSchema,
  signedUrlSchema,
  verificationDecisionSchema,
  verificationQueueItemSchema,
  verificationStatusSchema,
} from '@roadside/contracts';

import type { AppContext } from '../../context.js';
import {
  decide,
  documentSignedUrl,
  getMechanicDetail,
  listAuditLogs,
  listVerificationQueue,
} from '../../modules/mechanics/verification.js';
import { authorizeUser } from '../guard.js';

export function adminMechanicRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  hooks: { onSuspended?: (mechanicId: string) => Promise<void> } = {},
): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['admin'];
  const deps = { db: ctx.db.db, storage: ctx.storage, ...hooks };
  const idParams = z.object({ id: z.uuid() });
  const detail = { 200: adminMechanicDetailSchema };

  r.get(
    '/v1/admin/mechanics',
    {
      schema: {
        tags,
        querystring: z.object({
          status: verificationStatusSchema.optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
        }),
        response: { 200: z.array(verificationQueueItemSchema) },
      },
    },
    async (request) => {
      await authorizeUser(app, request, 'mechanic:verify');
      return listVerificationQueue(ctx.db.db, request.query);
    },
  );

  r.get(
    '/v1/admin/mechanics/:id',
    { schema: { tags, params: idParams, response: detail } },
    async (request) => {
      const { principal, meta } = await authorizeUser(app, request, 'mechanic:verify');
      return getMechanicDetail(deps, principal, request.params.id, meta);
    },
  );

  r.post(
    '/v1/admin/mechanics/:id/documents/:documentId/url',
    {
      schema: {
        tags,
        params: z.object({ id: z.uuid(), documentId: z.uuid() }),
        response: { 200: signedUrlSchema },
      },
    },
    async (request) => {
      const { principal, meta } = await authorizeUser(app, request, 'mechanic:verify');
      return documentSignedUrl(deps, principal, request.params.id, request.params.documentId, meta);
    },
  );

  const decisionRoute = (
    path: string,
    event: 'APPROVE' | 'REJECT' | 'SUSPEND' | 'REINSTATE',
    needsReason: boolean,
  ) =>
    r.post(
      `/v1/admin/mechanics/:id/${path}`,
      {
        schema: {
          tags,
          params: idParams,
          ...(needsReason ? { body: verificationDecisionSchema } : {}),
          response: detail,
        },
      },
      async (request) => {
        const { principal, meta } = await authorizeUser(app, request, 'mechanic:verify');
        const reason = needsReason ? (request.body as { reason: string }).reason : null;
        return decide(deps, principal, request.params.id, event, reason, meta);
      },
    );
  decisionRoute('approve', 'APPROVE', false);
  decisionRoute('reject', 'REJECT', true);
  decisionRoute('suspend', 'SUSPEND', true);
  decisionRoute('reinstate', 'REINSTATE', false);

  r.get(
    '/v1/admin/audit-logs',
    {
      schema: {
        tags,
        querystring: z.object({
          entityType: z.string().max(50).optional(),
          entityId: z.uuid().optional(),
          before: z.uuid().optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
        }),
        response: { 200: pageSchema(auditLogEntrySchema) },
      },
    },
    async (request) => {
      await authorizeUser(app, request, 'audit:read');
      return listAuditLogs(ctx.db.db, request.query);
    },
  );
}
