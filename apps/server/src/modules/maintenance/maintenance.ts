import { schema, sql, type Database } from '@roadside/database';

import { deleteOldLocations } from '../presence/presence.js';

export interface MaintenanceResult {
  locationsDeleted: number;
  idempotencyKeysDeleted: number;
  verificationsDeleted: number;
}

/**
 * Daily housekeeping (runs from the pg-boss schedule and the Cloud Scheduler call, ADR-0016):
 * location trail retention (DPDP), expired idempotency keys (24 h), expired auth tokens.
 */
export async function runDailyMaintenance(
  db: Database,
  retentionDays: number,
): Promise<MaintenanceResult> {
  const locationsDeleted = await deleteOldLocations(db, retentionDays);
  const keys = await db
    .delete(schema.idempotencyKeys)
    .where(sql`${schema.idempotencyKeys.expiresAt} < now()`)
    .returning({ id: schema.idempotencyKeys.id });
  const verifications = await db
    .delete(schema.verifications)
    .where(sql`${schema.verifications.expiresAt} < now() - interval '1 day'`)
    .returning({ id: schema.verifications.id });
  return {
    locationsDeleted,
    idempotencyKeysDeleted: keys.length,
    verificationsDeleted: verifications.length,
  };
}
