import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgTable,
  real,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from './auth.js';
import { id, timestamps } from './columns.js';
import { locationFlagKind, presenceEndReason } from './enums.js';
import { geographyPoint } from './geography.js';
import { mechanicProfiles } from './people.js';

export const mechanicPresenceSessions = pgTable(
  'mechanic_presence_sessions',
  {
    id: id(),
    mechanicId: uuid('mechanic_id')
      .notNull()
      .references(() => mechanicProfiles.id),
    onlineAt: timestamp('online_at', { withTimezone: true }).notNull().defaultNow(),
    offlineAt: timestamp('offline_at', { withTimezone: true }),
    offlineReason: presenceEndReason('offline_reason'),
    ...timestamps,
  },
  (t) => [
    // At most one open session per mechanic.
    uniqueIndex('mechanic_presence_open_uq')
      .on(t.mechanicId)
      .where(sql`${t.offlineAt} IS NULL`),
    index('mechanic_presence_online_ix').on(t.onlineAt),
  ],
);

/**
 * Sampled trail during active bookings only (≤ 1 point per 15 s or 50 m). Deleted after
 * LOCATION_RETENTION_DAYS by the daily maintenance job. booking_id gets its FK in Phase 4.
 */
export const mechanicLocations = pgTable(
  'mechanic_locations',
  {
    id: id(),
    mechanicId: uuid('mechanic_id')
      .notNull()
      .references(() => mechanicProfiles.id),
    bookingId: uuid('booking_id'),
    location: geographyPoint('location').notNull(),
    accuracyM: integer('accuracy_m').notNull(),
    speedMps: real('speed_mps'),
    heading: real('heading'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('mechanic_locations_booking_ix').on(t.bookingId, t.recordedAt),
    index('mechanic_locations_received_ix').on(t.receivedAt),
  ],
);

export const mechanicLocationFlags = pgTable(
  'mechanic_location_flags',
  {
    id: id(),
    mechanicId: uuid('mechanic_id')
      .notNull()
      .references(() => mechanicProfiles.id),
    kind: locationFlagKind('kind').notNull(),
    details: jsonb('details').notNull(),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index('mechanic_location_flags_mechanic_ix').on(t.mechanicId, t.createdAt)],
);
