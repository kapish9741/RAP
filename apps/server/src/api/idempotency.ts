import type { FastifyReply, FastifyRequest } from 'fastify';

import type { Principal } from '@roadside/auth';
import type { Database } from '@roadside/database';

import { AppError } from '../errors.js';
import {
  hashRequest,
  withIdempotency,
  type IdempotentResult,
} from '../modules/requests/idempotency.js';

const KEY_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

function scopeOf(principal: Principal | null, request: FastifyRequest): string {
  if (!principal) return `ip:${request.clientIp}`;
  if (principal.kind === 'guest') return `guest:${principal.guestContactId}`;
  if (principal.kind === 'user') return `user:${principal.userId}`;
  return 'system';
}

/**
 * Wraps a mutation so the same Idempotency-Key always yields the same response (architecture §7.6).
 * `work` receives the transaction the key is claimed in; do every write through it.
 */
export async function idempotent<T>(
  db: Database,
  request: FastifyRequest,
  reply: FastifyReply,
  principal: Principal | null,
  work: (tx: Database) => Promise<IdempotentResult<T>>,
) {
  const key = request.headers['idempotency-key'];
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
    throw new AppError('IDEMPOTENCY_KEY_REQUIRED', 'Send an Idempotency-Key header (a UUID works)');
  }
  const result = await withIdempotency(
    db,
    {
      scope: scopeOf(principal, request),
      key,
      requestHash: hashRequest(request.method, request.url, request.body),
    },
    work,
  );
  return reply.status(result.status).send(result.body);
}
