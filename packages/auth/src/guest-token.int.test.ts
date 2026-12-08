import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, eq, schema, sql, type DbHandle } from '@roadside/database';
import { createTestRequest, resetTestDatabase, testDatabaseUrl } from '@roadside/database/testing';

import { issueGuestToken, resolveGuestPrincipal, revokeGuestTokens } from './guest-token.js';

let handle: DbHandle;

beforeAll(async () => {
  await resetTestDatabase();
  handle = createDb({ connectionString: testDatabaseUrl(), max: 2 });
});

afterAll(async () => {
  await handle.close();
});

describe('guest token lifecycle', () => {
  it('resolves a fresh token to a guest principal scoped to its request', async () => {
    const { requestId, guestContactId } = await createTestRequest(handle.db);
    const token = await issueGuestToken(handle.db, { guestContactId, serviceRequestId: requestId });

    expect(await resolveGuestPrincipal(handle.db, token)).toEqual({
      kind: 'guest',
      guestContactId,
      serviceRequestId: requestId,
    });
  });

  it('never stores the plain token', async () => {
    const { requestId, guestContactId } = await createTestRequest(handle.db);
    const token = await issueGuestToken(handle.db, { guestContactId, serviceRequestId: requestId });
    const { rows } = await handle.pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM guest_access_tokens WHERE token_hash = $1',
      [token],
    );
    expect(rows[0]?.n).toBe(0);
  });

  it('rejects unknown, revoked and expired tokens', async () => {
    const first = await createTestRequest(handle.db);
    const token = await issueGuestToken(handle.db, {
      guestContactId: first.guestContactId,
      serviceRequestId: first.requestId,
    });

    expect(await resolveGuestPrincipal(handle.db, `gt_${'A'.repeat(43)}`)).toBeNull();

    await revokeGuestTokens(handle.db, first.requestId);
    expect(await resolveGuestPrincipal(handle.db, token)).toBeNull();

    const second = await createTestRequest(handle.db);
    const expiring = await issueGuestToken(handle.db, {
      guestContactId: second.guestContactId,
      serviceRequestId: second.requestId,
    });
    await handle.db
      .update(schema.guestAccessTokens)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(schema.guestAccessTokens.serviceRequestId, second.requestId));
    expect(await resolveGuestPrincipal(handle.db, expiring)).toBeNull();
  });

  it('rejects tokens of blocked guests', async () => {
    const { requestId, guestContactId } = await createTestRequest(handle.db);
    const token = await issueGuestToken(handle.db, { guestContactId, serviceRequestId: requestId });
    await handle.db
      .update(schema.guestContacts)
      .set({ blockedAt: new Date() })
      .where(eq(schema.guestContacts.id, guestContactId));
    expect(await resolveGuestPrincipal(handle.db, token)).toBeNull();
  });
});
