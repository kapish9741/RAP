import pg from 'pg';

import { and, eq, isNull } from 'drizzle-orm';

import type { Database } from './client.js';
import { newId } from './ids.js';
import { runMigrations } from './migrate.js';
import { guestContacts, pricingRules, serviceCategories, serviceRequests } from './schema/index.js';
import { seedCatalog } from './seed/seed.js';

export const defaultTestDatabaseUrl = 'postgres://roadside:roadside@localhost:54320/roadside_test';

export function testDatabaseUrl(): string {
  return process.env.TEST_DATABASE_URL ?? defaultTestDatabaseUrl;
}

/**
 * Drops everything and re-applies migrations. Refuses to run unless the database name ends in
 * `_test`, so a misconfigured URL can never wipe a real database.
 */
export async function resetTestDatabase(connectionString = testDatabaseUrl()): Promise<void> {
  const name = new URL(connectionString).pathname.slice(1);
  if (!name.endsWith('_test')) {
    throw new Error(`Refusing to reset database "${name}": name must end with _test`);
  }
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(`
      DROP SCHEMA IF EXISTS public CASCADE;
      DROP SCHEMA IF EXISTS drizzle CASCADE;
      DROP SCHEMA IF EXISTS pgboss CASCADE;
      CREATE SCHEMA public;
    `);
  } finally {
    await client.end();
  }
  await runMigrations(connectionString);
}

/**
 * Inserts a minimal valid guest service request (seeding the catalog if needed). For tests that
 * need a real request row, e.g. guest tokens, without running dispatch.
 */
export async function createTestRequest(
  db: Database,
  overrides: { phoneE164?: string; categoryCode?: string; vehicleType?: 'BIKE' | 'CAR' } = {},
): Promise<{ requestId: string; guestContactId: string }> {
  await seedCatalog(db);
  const phone =
    overrides.phoneE164 ?? `+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const vehicleType = overrides.vehicleType ?? 'BIKE';
  const [category] = await db
    .select()
    .from(serviceCategories)
    .where(eq(serviceCategories.code, overrides.categoryCode ?? 'TYRE'));
  const [rule] = await db
    .select()
    .from(pricingRules)
    .where(
      and(
        eq(pricingRules.categoryId, category!.id),
        eq(pricingRules.vehicleType, vehicleType),
        isNull(pricingRules.effectiveTo),
      ),
    );
  const [guest] = await db
    .insert(guestContacts)
    .values({ name: 'Test Guest', phoneE164: phone, consentVersion: 'test', consentAt: new Date() })
    .returning();
  const [request] = await db
    .insert(serviceRequests)
    .values({
      id: newId(),
      guestContactId: guest!.id,
      contactName: 'Test Guest',
      contactPhoneE164: phone,
      vehicleType,
      categoryId: category!.id,
      pickupLocation: { lat: 28.9931, lng: 77.0151 },
      pricingRuleId: rule!.id,
      priceEstimate: {},
    })
    .returning();
  return { requestId: request!.id, guestContactId: guest!.id };
}
