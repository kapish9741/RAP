import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from './auth.js';
import { id, timestamps } from './columns.js';
import { vehicleType } from './enums.js';
import { equipment, skills } from './people.js';

export const serviceCategories = pgTable(
  'service_categories',
  {
    id: id(),
    code: text('code').notNull().unique('service_categories_code_uq'),
    nameEn: text('name_en').notNull(),
    nameHi: text('name_hi').notNull(),
    descriptionEn: text('description_en').notNull(),
    descriptionHi: text('description_hi').notNull(),
    isRoadsideCompletable: boolean('is_roadside_completable').notNull(),
    requiresTowing: boolean('requires_towing').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: smallint('sort_order').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    check(
      'service_categories_kind_ck',
      sql`NOT (${t.isRoadsideCompletable} AND ${t.requiresTowing})`,
    ),
  ],
);

export const categoryVehicleTypes = pgTable(
  'category_vehicle_types',
  {
    categoryId: uuid('category_id')
      .notNull()
      .references(() => serviceCategories.id, { onDelete: 'cascade' }),
    vehicleType: vehicleType('vehicle_type').notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.categoryId, t.vehicleType] })],
);

export const categoryRequiredSkills = pgTable(
  'category_required_skills',
  {
    categoryId: uuid('category_id')
      .notNull()
      .references(() => serviceCategories.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.categoryId, t.skillId] })],
);

export const categoryRequiredEquipment = pgTable(
  'category_required_equipment',
  {
    categoryId: uuid('category_id')
      .notNull()
      .references(() => serviceCategories.id, { onDelete: 'cascade' }),
    equipmentId: uuid('equipment_id')
      .notNull()
      .references(() => equipment.id),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.categoryId, t.equipmentId] })],
);

/**
 * Versioned: a price change closes the live row (effective_to) and inserts a new one, so every
 * request and payment can point at the exact rule it was priced with.
 */
export const pricingRules = pgTable(
  'pricing_rules',
  {
    id: id(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => serviceCategories.id),
    vehicleType: vehicleType('vehicle_type').notNull(),
    baseFeePaise: bigint('base_fee_paise', { mode: 'number' }).notNull(),
    visitFeePaise: bigint('visit_fee_paise', { mode: 'number' }).notNull(),
    perKmPaise: bigint('per_km_paise', { mode: 'number' }).notNull().default(0),
    includedKm: integer('included_km').notNull().default(0),
    nightSurchargeBps: integer('night_surcharge_bps').notNull().default(0),
    nightStartLocal: text('night_start_local').notNull().default('22:00'),
    nightEndLocal: text('night_end_local').notNull().default('06:00'),
    cancellationFeePaise: bigint('cancellation_fee_paise', { mode: 'number' }).notNull().default(0),
    cancellationGraceS: integer('cancellation_grace_s').notNull().default(120),
    commissionBps: integer('commission_bps').notNull().default(0),
    effectiveFrom: timestamp('effective_from', { withTimezone: true }).notNull().defaultNow(),
    effectiveTo: timestamp('effective_to', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('pricing_rules_live_uq')
      .on(t.categoryId, t.vehicleType)
      .where(sql`${t.effectiveTo} IS NULL`),
    check(
      'pricing_rules_amounts_ck',
      sql`${t.baseFeePaise} >= 0 AND ${t.visitFeePaise} >= 0 AND ${t.perKmPaise} >= 0 AND ${t.cancellationFeePaise} >= 0 AND ${t.includedKm} >= 0`,
    ),
    check('pricing_rules_visit_ck', sql`${t.visitFeePaise} <= ${t.baseFeePaise}`),
    check(
      'pricing_rules_bps_ck',
      sql`${t.nightSurchargeBps} BETWEEN 0 AND 10000 AND ${t.commissionBps} BETWEEN 0 AND 5000`,
    ),
    check(
      'pricing_rules_night_ck',
      sql`${t.nightStartLocal} ~ '^[0-2][0-9]:[0-5][0-9]$' AND ${t.nightEndLocal} ~ '^[0-2][0-9]:[0-5][0-9]$'`,
    ),
  ],
);

/** Tunable platform parameters (dispatch radii, offer TTL, …); every change is audited. */
export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id),
  ...timestamps,
});
