import type { FastifyInstance, FastifyRequest } from 'fastify';

import { assertCan, type Action, type Principal, type ResourceScope } from '@roadside/auth';

import { AppError } from '../errors.js';
import type { SessionUser } from '../modules/identity/principal.js';
import type { RequestMeta } from '../modules/audit/audit.js';

export function requestMeta(request: FastifyRequest): RequestMeta {
  return { ip: request.clientIp, userAgent: request.headers['user-agent'], requestId: request.id };
}

/** Resolves the signed-in user and checks the action in one step. Handlers never compare roles. */
export async function authorizeUser(
  app: FastifyInstance,
  request: FastifyRequest,
  action: Action,
  scope?: ResourceScope,
): Promise<{
  principal: Extract<Principal, { kind: 'user' }>;
  user: SessionUser;
  meta: RequestMeta;
}> {
  const resolved = await app.principalOf(request);
  if (!resolved?.user || resolved.principal.kind !== 'user') {
    throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  }
  assertCan(resolved.principal, action, scope);
  return { principal: resolved.principal, user: resolved.user, meta: requestMeta(request) };
}

/** Reads a single uploaded file into memory, enforcing the byte limit while streaming. */
export async function readUpload(request: FastifyRequest, maxBytes: number): Promise<Uint8Array> {
  const file = await request.file({ limits: { fileSize: maxBytes, files: 1 } });
  if (!file) throw new AppError('VALIDATION', 'Attach a file');
  return new Uint8Array(await file.toBuffer());
}
