import { fileURLToPath } from 'node:url';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

export const defaultMigrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));

/**
 * Applies pending migrations in one transaction. Run it as a separate deploy step,
 * never on server startup, so two instances can't race (architecture §12.5).
 */
export async function runMigrations(
  connectionString: string,
  migrationsFolder = defaultMigrationsFolder,
): Promise<void> {
  const client = new pg.Client({ connectionString, application_name: 'roadside-migrate' });
  await client.connect();
  try {
    await migrate(drizzle(client), { migrationsFolder });
  } finally {
    await client.end();
  }
}
