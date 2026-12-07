import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, eq, schema, seedReferenceData, sql, type DbHandle } from '@roadside/database';
import { resetTestDatabase, testDatabaseUrl } from '@roadside/database/testing';

import { findCandidates, type CandidateQuery } from './proximity.js';

let handle: DbHandle;
const pickup = { lat: 28.9931, lng: 77.0151 };

async function mechanic(opts: {
  name: string;
  at: { lat: number; lng: number };
  status?: 'APPROVED' | 'SUBMITTED' | 'SUSPENDED';
  freshSeconds?: number;
  radiusM?: number;
  base?: { lat: number; lng: number };
  vehicleTypes?: Array<'BIKE' | 'CAR'>;
  skills?: string[];
  simulated?: boolean;
}) {
  const db = handle.db;
  const [user] = await db
    .insert(schema.users)
    .values({ name: opts.name, email: `${opts.name}@example.com`, role: 'MECHANIC' })
    .returning();
  const [m] = await db
    .insert(schema.mechanicProfiles)
    .values({
      userId: user!.id,
      displayName: opts.name,
      verificationStatus: opts.status ?? 'APPROVED',
      lastLocation: opts.at,
      serviceRadiusM: opts.radiusM ?? 10_000,
      baseLocation: opts.base ?? null,
      isSimulated: opts.simulated ?? false,
    })
    .returning();
  await db.execute(
    sql`UPDATE mechanic_profiles SET last_location_at = now() - make_interval(secs => ${opts.freshSeconds ?? 10}) WHERE id = ${m!.id}`,
  );
  for (const v of opts.vehicleTypes ?? ['BIKE']) {
    await db.insert(schema.mechanicVehicleTypes).values({ mechanicId: m!.id, vehicleType: v });
  }
  for (const code of opts.skills ?? ['TYRE_REPAIR']) {
    const [skill] = await db.select().from(schema.skills).where(eq(schema.skills.code, code));
    await db.insert(schema.mechanicSkills).values({ mechanicId: m!.id, skillId: skill!.id });
  }
  return m!.id;
}

const query = (over: Partial<CandidateQuery> = {}): CandidateQuery => ({
  point: pickup,
  radiusM: 5000,
  vehicleType: 'BIKE',
  requiredSkillCodes: ['TYRE_REPAIR'],
  requiredEquipmentCodes: [],
  freshnessSeconds: 120,
  includeSimulated: false,
  limit: 20,
  ...over,
});

beforeAll(async () => {
  await resetTestDatabase();
  handle = createDb({ connectionString: testDatabaseUrl(), max: 2 });
  await seedReferenceData(handle.db);
});
afterAll(async () => {
  await handle.close();
});

describe('findCandidates', () => {
  it('returns eligible mechanics nearest first and applies every filter', async () => {
    const near = await mechanic({ name: 'near', at: { lat: 28.995, lng: 77.016 } });
    const far = await mechanic({ name: 'far', at: { lat: 29.02, lng: 77.03 } });
    await mechanic({ name: 'outside5km', at: { lat: 29.06, lng: 77.0151 } });
    await mechanic({ name: 'pending', at: { lat: 28.994, lng: 77.015 }, status: 'SUBMITTED' });
    await mechanic({ name: 'stale', at: { lat: 28.994, lng: 77.015 }, freshSeconds: 600 });
    await mechanic({ name: 'caronly', at: { lat: 28.994, lng: 77.015 }, vehicleTypes: ['CAR'] });
    await mechanic({ name: 'battery', at: { lat: 28.994, lng: 77.015 }, skills: ['BATTERY'] });
    await mechanic({
      name: 'smallradius',
      at: { lat: 28.994, lng: 77.015 },
      radiusM: 1000,
      base: { lat: 29.03, lng: 77.0151 },
    });
    await mechanic({ name: 'bot', at: { lat: 28.994, lng: 77.015 }, simulated: true });

    const results = await findCandidates(handle.db, query());
    expect(results.map((r) => r.mechanicId)).toEqual([near, far]);
    expect(results[0]!.distanceM).toBeLessThan(results[1]!.distanceM);
  });

  it('honours exclusions and the simulated switch', async () => {
    const all = await findCandidates(handle.db, query({ includeSimulated: true }));
    expect(all.length).toBe(3); // near, far, bot
    const excluded = await findCandidates(
      handle.db,
      query({ excludeMechanicIds: [all[0]!.mechanicId] }),
    );
    expect(excluded.map((r) => r.mechanicId)).not.toContain(all[0]!.mechanicId);
  });

  it('treats an unknown required skill as unsatisfiable rather than ignoring it', async () => {
    expect(
      await findCandidates(handle.db, query({ requiredSkillCodes: ['NO_SUCH_SKILL'] })),
    ).toEqual([]);
  });

  it('widens with the radius', async () => {
    const wide = await findCandidates(handle.db, query({ radiusM: 20_000 }));
    expect(wide.length).toBeGreaterThan((await findCandidates(handle.db, query())).length);
  });
});
