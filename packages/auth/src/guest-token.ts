import { createHash, randomBytes } from 'node:crypto';

import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';

import { newId, schema, type Database } from '@roadside/database';

import type { Principal } from './permissions.js';

const PREFIX = 'gt_';
/** 32 random bytes → 43 base64url characters. */
const TOKEN_PATTERN = /^gt_[A-Za-z0-9_-]{43}$/;

/** Hex SHA-256 of the token. Tokens carry 256 bits of entropy, so a fast hash is the right tool. */
export function hashGuestToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function isWellFormedGuestToken(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

export function generateGuestToken(): { token: string; tokenHash: string } {
  const token = PREFIX + randomBytes(32).toString('base64url');
  return { token, tokenHash: hashGuestToken(token) };
}

/**
 * Creates a token for one service request and returns the plain token. Callers show it to the
 * guest exactly once; only the hash is stored. Pass a transaction so it commits with the request.
 */
export async function issueGuestToken(
  db: Database,
  input: { guestContactId: string; serviceRequestId: string },
): Promise<string> {
  const { token, tokenHash } = generateGuestToken();
  await db.insert(schema.guestAccessTokens).values({
    id: newId(),
    guestContactId: input.guestContactId,
    serviceRequestId: input.serviceRequestId,
    tokenHash,
  });
  return token;
}

/** Resolves a presented token to a guest principal, or null if unknown, revoked, expired or blocked. */
export async function resolveGuestPrincipal(
  db: Database,
  token: string,
): Promise<Extract<Principal, { kind: 'guest' }> | null> {
  if (!isWellFormedGuestToken(token)) return null;

  const t = schema.guestAccessTokens;
  const g = schema.guestContacts;
  const [row] = await db
    .select({ guestContactId: t.guestContactId, serviceRequestId: t.serviceRequestId })
    .from(t)
    .innerJoin(g, eq(g.id, t.guestContactId))
    .where(
      and(
        eq(t.tokenHash, hashGuestToken(token)),
        isNull(t.revokedAt),
        or(isNull(t.expiresAt), gt(t.expiresAt, sql`now()`)),
        isNull(g.blockedAt),
      ),
    )
    .limit(1);

  return row ? { kind: 'guest', ...row } : null;
}

export async function revokeGuestTokens(db: Database, serviceRequestId: string): Promise<void> {
  await db
    .update(schema.guestAccessTokens)
    .set({ revokedAt: sql`now()` })
    .where(
      and(
        eq(schema.guestAccessTokens.serviceRequestId, serviceRequestId),
        isNull(schema.guestAccessTokens.revokedAt),
      ),
    );
}
