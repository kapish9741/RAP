import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, newId, schema, type DbHandle } from '@roadside/database';
import { resetTestDatabase, testDatabaseUrl } from '@roadside/database/testing';

import { issueGuestToken, resolveGuestPrincipal, revokeGuestTokens } from './guest-token.js';

let handle: DbHandle;

beforeAll(async () => {
  await resetTestDatabase();
  handle = createDb({ connectionString: testDatabaseUrl(), max: 2 });
});

afterAll(async () => {
  await handle.close();
});

async function newGuest(): Promise<string> {
  const [row] = await handle.db
    .insert(schema.guestContacts)
    .values({
      name: 'Ravi',
      phoneE164: '+919812345678',
      consentVersion: 'v1',
      consentAt: new Date(),
    })
    .returning({ id: schema.guestContacts.id });
  return row!.id;
}

describe('guest token lifecycle', () => {
  it('resolves a fresh token to a guest principal scoped to its request', async () => {
    const guestContactId = await newGuest();
    const serviceRequestId = newId();
    const token = await issueGuestToken(handle.db, { guestContactId, serviceRequestId });

    expect(await resolveGuestPrincipal(handle.db, token)).toEqual({
      kind: 'guest',
      guestContactId,
      serviceRequestId,
    });
  });

  it('never stores the plain token', async () => {
    const token = await issueGuestToken(handle.db, {
      guestContactId: await newGuest(),
      serviceRequestId: newId(),
    });
    const { rows } = await handle.pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM guest_access_tokens WHERE token_hash = $1',
      [token],
    );
    expect(rows[0]?.n).toBe(0);
  });

  it('rejects unknown, revoked and expired tokens', async () => {
    const guestContactId = await newGuest();
    const serviceRequestId = newId();
    const token = await issueGuestToken(handle.db, { guestContactId, serviceRequestId });

    expect(await resolveGuestPrincipal(handle.db, `gt_${'A'.repeat(43)}`)).toBeNull();

    await revokeGuestTokens(handle.db, serviceRequestId);
    expect(await resolveGuestPrincipal(handle.db, token)).toBeNull();

    const expiringRequestId = newId();
    const expiring = await issueGuestToken(handle.db, {
      guestContactId,
      serviceRequestId: expiringRequestId,
    });
    await handle.db
      .update(schema.guestAccessTokens)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(schema.guestAccessTokens.serviceRequestId, expiringRequestId));
    expect(await resolveGuestPrincipal(handle.db, expiring)).toBeNull();
  });

  it('rejects tokens of blocked guests', async () => {
    const guestContactId = await newGuest();
    const token = await issueGuestToken(handle.db, { guestContactId, serviceRequestId: newId() });
    await handle.db
      .update(schema.guestContacts)
      .set({ blockedAt: new Date() })
      .where(eq(schema.guestContacts.id, guestContactId));
    expect(await resolveGuestPrincipal(handle.db, token)).toBeNull();
  });
});
