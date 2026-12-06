import pg from 'pg';

import { runMigrations } from './migrate.js';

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
