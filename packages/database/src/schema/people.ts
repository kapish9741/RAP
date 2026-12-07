import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from './auth.js';
import { id, timestamps } from './columns.js';
import { documentKind, documentReviewStatus, vehicleType, verificationStatus } from './enums.js';
import { geographyPoint } from './geography.js';

export const customerProfiles = pgTable('customer_profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  consentVersion: text('consent_version').notNull(),
  consentAt: timestamp('consent_at', { withTimezone: true }).notNull(),
  ...timestamps,
});

export const vehicles = pgTable(
  'vehicles',
  {
    id: id(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => users.id),
    vehicleType: vehicleType('vehicle_type').notNull(),
    make: text('make').notNull(),
    model: text('model').notNull(),
    regNumber: text('reg_number'),
    colour: text('colour'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('vehicles_owner_ix')
      .on(t.ownerUserId)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const skills = pgTable('skills', {
  id: id(),
  code: text('code').notNull().unique('skills_code_uq'),
  nameEn: text('name_en').notNull(),
  nameHi: text('name_hi').notNull(),
  ...timestamps,
});

export const equipment = pgTable('equipment', {
  id: id(),
  code: text('code').notNull().unique('equipment_code_uq'),
  nameEn: text('name_en').notNull(),
  nameHi: text('name_hi').notNull(),
  ...timestamps,
});

export const mechanicProfiles = pgTable(
  'mechanic_profiles',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id)
      .unique('mechanic_profiles_user_uq'),
    displayName: text('display_name').notNull(),
    phoneE164: text('phone_e164'),
    photoKey: text('photo_key'),
    verificationStatus: verificationStatus('verification_status').notNull().default('DRAFT'),
    rejectionReason: text('rejection_reason'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    /** Only the masked form, e.g. XXXX-XXXX-1234. Full Aadhaar numbers are never stored. */
    aadhaarMasked: text('aadhaar_masked'),
    ownVehicleDesc: text('own_vehicle_desc'),
    ownVehicleReg: text('own_vehicle_reg'),
    /** Home/shop location the service radius is measured from. */
    baseLocation: geographyPoint('base_location'),
    /** Last accepted position, synced from Redis at most once a minute (architecture §6.1). */
    lastLocation: geographyPoint('last_location'),
    lastLocationAt: timestamp('last_location_at', { withTimezone: true }),
    lastLocationAccuracyM: integer('last_location_accuracy_m'),
    serviceRadiusM: integer('service_radius_m').notNull().default(10_000),
    ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('0'),
    ratingCount: integer('rating_count').notNull().default(0),
    lastAssignedAt: timestamp('last_assigned_at', { withTimezone: true }),
    isFlagged: boolean('is_flagged').notNull().default(false),
    isSimulated: boolean('is_simulated').notNull().default(false),
    ...timestamps,
  },
  (t) => [
    check('mechanic_profiles_radius_ck', sql`${t.serviceRadiusM} BETWEEN 1000 AND 30000`),
    check(
      'mechanic_profiles_aadhaar_ck',
      sql`${t.aadhaarMasked} IS NULL OR ${t.aadhaarMasked} ~ '^XXXX-XXXX-[0-9]{4}$'`,
    ),
    check(
      'mechanic_profiles_phone_ck',
      sql`${t.phoneE164} IS NULL OR ${t.phoneE164} ~ '^\\+91[6-9][0-9]{9}$'`,
    ),
    index('mechanic_profiles_status_ix').on(t.verificationStatus),
  ],
);

export const mechanicDocuments = pgTable(
  'mechanic_documents',
  {
    id: id(),
    mechanicId: uuid('mechanic_id')
      .notNull()
      .references(() => mechanicProfiles.id),
    kind: documentKind('kind').notNull(),
    storageKey: text('storage_key').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: text('sha256').notNull(),
    reviewStatus: documentReviewStatus('review_status').notNull().default('PENDING'),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('mechanic_documents_mechanic_ix').on(t.mechanicId),
    check('mechanic_documents_size_ck', sql`${t.sizeBytes} > 0 AND ${t.sizeBytes} <= 10485760`),
  ],
);

export const mechanicSkills = pgTable(
  'mechanic_skills',
  {
    mechanicId: uuid('mechanic_id')
      .notNull()
      .references(() => mechanicProfiles.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.mechanicId, t.skillId] })],
);

export const mechanicEquipment = pgTable(
  'mechanic_equipment',
  {
    mechanicId: uuid('mechanic_id')
      .notNull()
      .references(() => mechanicProfiles.id, { onDelete: 'cascade' }),
    equipmentId: uuid('equipment_id')
      .notNull()
      .references(() => equipment.id),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.mechanicId, t.equipmentId] })],
);

export const mechanicVehicleTypes = pgTable(
  'mechanic_vehicle_types',
  {
    mechanicId: uuid('mechanic_id')
      .notNull()
      .references(() => mechanicProfiles.id, { onDelete: 'cascade' }),
    vehicleType: vehicleType('vehicle_type').notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.mechanicId, t.vehicleType] })],
);

export const mechanicAvailability = pgTable(
  'mechanic_availability',
  {
    id: id(),
    mechanicId: uuid('mechanic_id')
      .notNull()
      .references(() => mechanicProfiles.id, { onDelete: 'cascade' }),
    dayOfWeek: smallint('day_of_week').notNull(),
    startLocal: time('start_local').notNull(),
    endLocal: time('end_local').notNull(),
    ...timestamps,
  },
  (t) => [
    check('mechanic_availability_day_ck', sql`${t.dayOfWeek} BETWEEN 0 AND 6`),
    check('mechanic_availability_window_ck', sql`${t.startLocal} < ${t.endLocal}`),
    uniqueIndex('mechanic_availability_slot_uq').on(t.mechanicId, t.dayOfWeek, t.startLocal),
  ],
);
