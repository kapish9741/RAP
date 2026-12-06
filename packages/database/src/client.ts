import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import * as schema from './schema/index.js';

export type Database = NodePgDatabase<typeof schema>;

export interface DbHandle {
  db: Database;
  pool: pg.Pool;
  close: () => Promise<void>;
}

export interface CreateDbOptions {
  connectionString: string;
  /** Pool size per process. Small on purpose: hosted pilot databases allow few connections. */
  max?: number;
  applicationName?: string;
  /** Called when an idle pooled connection errors (e.g. the server restarted). */
  onPoolError?: (error: Error) => void;
}

export function createDb(options: CreateDbOptions): DbHandle {
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    max: options.max ?? 10,
    application_name: options.applicationName ?? 'roadside',
    statement_timeout: 15_000,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  // Without a listener, an idle-client error would crash the process.
  pool.on('error', (error) => options.onPoolError?.(error));

  const db = drizzle(pool, { schema });
  return { db, pool, close: () => pool.end() };
}
