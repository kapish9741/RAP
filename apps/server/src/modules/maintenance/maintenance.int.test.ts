import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, schema, sql, type DbHandle } from '@roadside/database';
import { resetTestDatabase, testDatabaseUrl } from '@roadside/database/testing';

import { runDailyMaintenance } from './maintenance.js';

let handle: DbHandle;
beforeAll(async () => {
  await resetTestDatabase();
  handle = createDb({ connectionString: testDatabaseUrl(), max: 2 });
});
afterAll(async () => {
  await handle.close();
});

describe('daily maintenance', () => {
  it('removes expired idempotency keys and stale verification tokens, keeping live ones', async () => {
    await handle.db.insert(schema.idempotencyKeys).values([
      {
        scope: 'ip:1',
        key: 'old-key-0001',
        requestHash: 'h',
        expiresAt: sql`now() - interval '1 hour'`,
      },
      { scope: 'ip:1', key: 'new-key-0001', requestHash: 'h' },
    ]);
    await handle.db.insert(schema.verifications).values([
      { identifier: 'a', value: 'v', expiresAt: new Date(Date.now() - 3 * 86400_000) },
      { identifier: 'b', value: 'v', expiresAt: new Date(Date.now() + 3600_000) },
    ]);
    const result = await runDailyMaintenance(handle.db, 30);
    expect(result).toMatchObject({ idempotencyKeysDeleted: 1, verificationsDeleted: 1 });
    expect(await handle.db.select().from(schema.idempotencyKeys)).toHaveLength(1);
  });
});
