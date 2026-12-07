import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, type DbHandle } from './client.js';
import { auditLogs, mechanicProfiles, skills, users } from './schema/index.js';
import { seedReferenceData } from './seed/seed.js';
import { resetTestDatabase, testDatabaseUrl } from './testing.js';

let handle: DbHandle;

beforeAll(async () => {
  await resetTestDatabase();
  handle = createDb({ connectionString: testDatabaseUrl(), max: 2 });
});

afterAll(async () => {
  await handle.close();
});

/** Postgres error code from a failed drizzle query (drizzle wraps the driver error in `cause`). */
function pgCode(error: unknown): string | undefined {
  const e = error as { code?: string; cause?: { code?: string } };
  return e.code ?? e.cause?.code;
}

async function expectPgError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error, `expected Postgres error ${code}`).toBeDefined();
  expect(pgCode(error)).toBe(code);
}

describe('migrations', () => {
  it('enable PostGIS', async () => {
    const { rows } = await handle.pool.query<{ v: string }>('SELECT postgis_lib_version() AS v');
    expect(rows[0]?.v).toMatch(/^3\./);
  });

  it('attach the updated_at trigger to every table that has an updated_at column', async () => {
    const { rows } = await handle.pool.query<{ table_name: string }>(`
      SELECT c.table_name
      FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.column_name = 'updated_at'
        AND NOT EXISTS (
          SELECT 1 FROM pg_trigger t
          JOIN pg_class k ON k.oid = t.tgrelid
          JOIN pg_proc p ON p.oid = t.tgfoid
          WHERE k.relname = c.table_name AND p.proname = 'set_updated_at' AND NOT t.tgisinternal
        )`);
    expect(rows.map((r) => r.table_name)).toEqual([]);
  });
});

describe('users constraints', () => {
  it('treats emails case-insensitively for uniqueness', async () => {
    await handle.db.insert(users).values({ name: 'A', email: 'Asha@Example.com' });
    await expectPgError(
      handle.db.insert(users).values({ name: 'B', email: 'asha@example.com' }),
      '23505',
    );
  });

  it('accepts only Indian mobile numbers in E.164', async () => {
    await handle.db
      .insert(users)
      .values({ name: 'C', email: 'c@example.com', phoneE164: '+919812345678' });
    await expectPgError(
      handle.db
        .insert(users)
        .values({ name: 'D', email: 'd@example.com', phoneE164: '9812345678' }),
      '23514',
    );
  });

  it('defaults new users to the CUSTOMER role and English', async () => {
    const [row] = await handle.db
      .insert(users)
      .values({ name: 'E', email: 'e@example.com' })
      .returning();
    expect(row?.role).toBe('CUSTOMER');
    expect(row?.preferredLocale).toBe('en');
  });
});

describe('trigger functions', () => {
  it('set_updated_at bumps updated_at on raw SQL updates', async () => {
    const [row] = await handle.db
      .insert(users)
      .values({ name: 'F', email: 'f@example.com', updatedAt: new Date('2020-01-01T00:00:00Z') })
      .returning();
    await handle.pool.query('UPDATE users SET name = $1 WHERE id = $2', ['F2', row?.id]);
    const [after] = await handle.db
      .select()
      .from(users)
      .where(eq(users.id, row?.id ?? ''));
    expect(after?.updatedAt.getTime()).toBeGreaterThan(new Date('2020-01-02').getTime());
  });

  it('forbid_mutation makes a table append-only', async () => {
    await handle.db.execute(sql`
      CREATE TABLE append_only_probe (id int);
      CREATE TRIGGER append_only_probe_guard BEFORE UPDATE OR DELETE ON append_only_probe
        FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
      INSERT INTO append_only_probe VALUES (1);
    `);
    await expectPgError(handle.db.execute(sql`UPDATE append_only_probe SET id = 2`), '23001');
    await expectPgError(handle.db.execute(sql`DELETE FROM append_only_probe`), '23001');
    await handle.db.execute(sql`DROP TABLE append_only_probe`);
  });
});

describe('geography columns', () => {
  it('round-trip { lat, lng } through PostGIS', async () => {
    const [user] = await handle.db
      .insert(users)
      .values({ name: 'M', email: 'geo@example.com' })
      .returning();
    const [mechanic] = await handle.db
      .insert(mechanicProfiles)
      .values({ userId: user!.id, displayName: 'M', baseLocation: { lat: 28.9931, lng: 77.0151 } })
      .returning();
    expect(mechanic?.baseLocation?.lat).toBeCloseTo(28.9931, 6);
    expect(mechanic?.baseLocation?.lng).toBeCloseTo(77.0151, 6);

    // Distance from the Sonipat clock tower to a point ~1.45 km east, computed by PostGIS.
    const { rows } = await handle.pool.query<{ m: number }>(
      `SELECT ST_Distance(base_location, ST_SetSRID(ST_MakePoint(77.03, 28.9931), 4326)::geography) AS m
       FROM mechanic_profiles WHERE id = $1`,
      [mechanic?.id],
    );
    expect(rows[0]?.m).toBeGreaterThan(1400);
    expect(rows[0]?.m).toBeLessThan(1500);
  });
});

describe('audit_logs', () => {
  it('is append-only', async () => {
    const [row] = await handle.db
      .insert(auditLogs)
      .values({ actorRole: 'SYSTEM', action: 'test.event', entityType: 'test' })
      .returning();
    await expectPgError(
      handle.db.execute(sql`UPDATE audit_logs SET action = 'x' WHERE id = ${row?.id}`),
      '23001',
    );
    await expectPgError(
      handle.db.execute(sql`DELETE FROM audit_logs WHERE id = ${row?.id}`),
      '23001',
    );
  });
});

describe('reference data seed', () => {
  it('is idempotent', async () => {
    await seedReferenceData(handle.db);
    await seedReferenceData(handle.db);
    const rows = await handle.db.select().from(skills);
    expect(rows.map((r) => r.code).sort()).toContain('TOWING');
    expect(rows).toHaveLength(7);
  });
});
