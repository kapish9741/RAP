import type { FastifyInstance, FastifyRequest } from 'fastify';

import type { Principal } from '@roadside/auth';

import type { AppContext } from '../../context.js';
import {
  resolvePrincipal,
  toFetchHeaders,
  type ResolvedPrincipal,
  type SessionUser,
} from '../../modules/identity/principal.js';
import { AppError } from '../../errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Lazily resolved; use `requirePrincipal`/`requireUser` in handlers. */
    resolvedPrincipal: Promise<ResolvedPrincipal | null> | undefined;
  }
}

export function registerPrincipal(
  app: FastifyInstance,
  ctx: Pick<AppContext, 'auth' | 'db'>,
): void {
  app.decorateRequest('resolvedPrincipal', undefined);
  app.decorate('principalOf', (request: FastifyRequest) => {
    request.resolvedPrincipal ??= resolvePrincipal(
      { auth: ctx.auth, db: ctx.db.db },
      { headers: toFetchHeaders(request.headers) },
    );
    return request.resolvedPrincipal;
  });
}

declare module 'fastify' {
  interface FastifyInstance {
    principalOf: (request: FastifyRequest) => Promise<ResolvedPrincipal | null>;
  }
}

export async function requirePrincipal(
  app: FastifyInstance,
  request: FastifyRequest,
): Promise<Principal> {
  const resolved = await app.principalOf(request);
  if (!resolved) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  return resolved.principal;
}

export async function requireUser(
  app: FastifyInstance,
  request: FastifyRequest,
): Promise<SessionUser> {
  const resolved = await app.principalOf(request);
  if (!resolved?.user) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  return resolved.user;
}
