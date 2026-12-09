import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  char,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from './auth.js';
import { pricingRules, serviceCategories } from './catalog.js';
import { id, timestamps } from './columns.js';
import {
  actorType,
  billingMode,
  bookingKind,
  bookingStatus,
  etaSource,
  idempotencyStatus,
  offerStatus,
  requestStatus,
  vehicleType,
} from './enums.js';
import { geographyPoint } from './geography.js';
import { guestContacts } from './guests.js';
import { mechanicProfiles, vehicles } from './people.js';

export const serviceRequests = pgTable(
  'service_requests',
  {
    id: id(),
    customerUserId: uuid('customer_user_id').references(() => users.id),
    guestContactId: uuid('guest_contact_id').references(() => guestContacts.id),
    contactName: text('contact_name').notNull(),
    contactPhoneE164: text('contact_phone_e164').notNull(),
    vehicleType: vehicleType('vehicle_type').notNull(),
    vehicleId: uuid('vehicle_id').references(() => vehicles.id),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => serviceCategories.id),
    description: text('description'),
    pickupLocation: geographyPoint('pickup_location').notNull(),
    pickupAccuracyM: integer('pickup_accuracy_m'),
    landmark: text('landmark'),
    dropoffLocation: geographyPoint('dropoff_location'),
    dropoffLabel: text('dropoff_label'),
    status: requestStatus('status').notNull().default('CREATED'),
    /** True from creation until the request (and any booking from it) is finished. */
    isActive: boolean('is_active').notNull().default(true),
    dispatchAttempt: smallint('dispatch_attempt').notNull().default(1),
    currentRadiusM: integer('current_radius_m'),
    pricingRuleId: uuid('pricing_rule_id')
      .notNull()
      .references(() => pricingRules.id),
    /** Snapshot of the estimate the customer confirmed. */
    priceEstimate: jsonb('price_estimate').notNull(),
    parentBookingId: uuid('parent_booking_id'),
    searchStartedAt: timestamp('search_started_at', { withTimezone: true }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    isSimulated: boolean('is_simulated').notNull().default(false),
    ...timestamps,
  },
  (t) => [
    check(
      'service_requests_owner_ck',
      sql`num_nonnulls(${t.customerUserId}, ${t.guestContactId}) = 1`,
    ),
    check('service_requests_phone_ck', sql`${t.contactPhoneE164} ~ '^\\+91[6-9][0-9]{9}$'`),
    // A person (by phone, guest or registered) has at most one live request.
    uniqueIndex('service_requests_active_phone_uq')
      .on(t.contactPhoneE164)
      .where(sql`${t.isActive}`),
    uniqueIndex('service_requests_active_customer_uq')
      .on(t.customerUserId)
      .where(sql`${t.isActive}`),
    index('service_requests_status_ix').on(t.status),
    index('service_requests_created_ix').on(t.createdAt),
  ],
);

export const serviceRequestEvents = pgTable(
  'service_request_events',
  {
    id: id(),
    serviceRequestId: uuid('service_request_id')
      .notNull()
      .references(() => serviceRequests.id),
    fromStatus: requestStatus('from_status'),
    toStatus: requestStatus('to_status').notNull(),
    actorType: actorType('actor_type').notNull(),
    actorId: uuid('actor_id'),
    reason: text('reason'),
    payload: jsonb('payload'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('service_request_events_request_ix').on(t.serviceRequestId, t.createdAt)],
);

export const dispatchRounds = pgTable(
  'dispatch_rounds',
  {
    id: id(),
    serviceRequestId: uuid('service_request_id')
      .notNull()
      .references(() => serviceRequests.id),
    dispatchAttempt: smallint('dispatch_attempt').notNull(),
    roundNo: smallint('round_no').notNull(),
    radiusM: integer('radius_m').notNull(),
    candidatesFound: integer('candidates_found').notNull(),
    offersMade: integer('offers_made').notNull(),
    outcome: text('outcome').notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex('dispatch_rounds_uq').on(t.serviceRequestId, t.dispatchAttempt, t.roundNo)],
);

export const dispatchOffers = pgTable(
  'dispatch_offers',
  {
    id: id(),
    serviceRequestId: uuid('service_request_id')
      .notNull()
      .references(() => serviceRequests.id),
    dispatchRoundId: uuid('dispatch_round_id').references(() => dispatchRounds.id),
    mechanicId: uuid('mechanic_id')
      .notNull()
      .references(() => mechanicProfiles.id),
    dispatchAttempt: smallint('dispatch_attempt').notNull(),
    status: offerStatus('status').notNull().default('PENDING'),
    rank: smallint('rank').notNull(),
    score: real('score').notNull(),
    distanceM: integer('distance_m').notNull(),
    etaS: integer('eta_s').notNull(),
    etaSource: etaSource('eta_source').notNull(),
    estEarningsPaise: bigint('est_earnings_paise', { mode: 'number' }).notNull(),
    offeredAt: timestamp('offered_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    rejectReason: text('reject_reason'),
    ...timestamps,
  },
  (t) => [
    // Never offer the same job to the same mechanic twice in one dispatch attempt.
    uniqueIndex('dispatch_offers_once_uq').on(t.serviceRequestId, t.dispatchAttempt, t.mechanicId),
    // A mechanic holds at most one pending offer at a time.
    uniqueIndex('dispatch_offers_one_pending_uq')
      .on(t.mechanicId)
      .where(sql`${t.status} = 'PENDING'`),
    // At most one accepted offer per request attempt.
    uniqueIndex('dispatch_offers_one_accepted_uq')
      .on(t.serviceRequestId, t.dispatchAttempt)
      .where(sql`${t.status} = 'ACCEPTED'`),
    index('dispatch_offers_status_expiry_ix').on(t.status, t.expiresAt),
  ],
);

/** Statuses during which a booking ties up its mechanic and request (architecture §3.2). */
export const ACTIVE_BOOKING_STATUSES = [
  'ASSIGNED',
  'EN_ROUTE',
  'ARRIVED',
  'IN_SERVICE',
  'VEHICLE_LOADED',
  'IN_TRANSIT_TO_GARAGE',
  'DELIVERED',
] as const;
const activeList = sql.raw(ACTIVE_BOOKING_STATUSES.map((s) => `'${s}'`).join(', '));

export const bookings = pgTable(
  'bookings',
  {
    id: id(),
    serviceRequestId: uuid('service_request_id')
      .notNull()
      .references(() => serviceRequests.id),
    acceptedOfferId: uuid('accepted_offer_id')
      .references(() => dispatchOffers.id)
      .unique('bookings_accepted_offer_uq'),
    mechanicId: uuid('mechanic_id')
      .notNull()
      .references(() => mechanicProfiles.id),
    customerUserId: uuid('customer_user_id').references(() => users.id),
    guestContactId: uuid('guest_contact_id').references(() => guestContacts.id),
    kind: bookingKind('kind').notNull(),
    status: bookingStatus('status').notNull().default('ASSIGNED'),
    startPin: char('start_pin', { length: 4 }).notNull(),
    pinAttempts: smallint('pin_attempts').notNull().default(0),
    pinLockedAt: timestamp('pin_locked_at', { withTimezone: true }),
    pinVerifiedAt: timestamp('pin_verified_at', { withTimezone: true }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
    enRouteAt: timestamp('en_route_at', { withTimezone: true }),
    arrivedAt: timestamp('arrived_at', { withTimezone: true }),
    serviceStartedAt: timestamp('service_started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason'),
    cancellationFeePaise: bigint('cancellation_fee_paise', { mode: 'number' }).notNull().default(0),
    /** VISIT_FEE_ONLY after the customer rejects a quote and ends the job (architecture §4.4). */
    billingMode: billingMode('billing_mode').notNull().default('STANDARD'),
    /** Arrival or delivery confirmed while GPS was poor (soft guard, architecture §4.3). */
    geoUnverified: boolean('geo_unverified').notNull().default(false),
    isSimulated: boolean('is_simulated').notNull().default(false),
    ...timestamps,
  },
  (t) => [
    check('bookings_owner_ck', sql`num_nonnulls(${t.customerUserId}, ${t.guestContactId}) = 1`),
    check('bookings_pin_ck', sql`${t.startPin} ~ '^[0-9]{4}$'`),
    // The database itself guarantees one active booking per request and per mechanic.
    uniqueIndex('bookings_active_request_uq')
      .on(t.serviceRequestId)
      .where(sql`${t.status} IN (${activeList})`),
    uniqueIndex('bookings_active_mechanic_uq')
      .on(t.mechanicId)
      .where(sql`${t.status} IN (${activeList})`),
    index('bookings_mechanic_ix').on(t.mechanicId, t.createdAt),
    index('bookings_status_ix').on(t.status),
  ],
);

export const bookingEvents = pgTable(
  'booking_events',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    fromStatus: bookingStatus('from_status'),
    toStatus: bookingStatus('to_status').notNull(),
    actorType: actorType('actor_type').notNull(),
    actorId: uuid('actor_id'),
    reason: text('reason'),
    payload: jsonb('payload'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('booking_events_booking_ix').on(t.bookingId, t.createdAt)],
);

/** Idempotency-Key records, written in the same transaction as the mutation (architecture §7.6). */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: id(),
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    status: idempotencyStatus('status').notNull().default('IN_PROGRESS'),
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body'),
    expiresAt: timestamp('expires_at', { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '24 hours'`),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('idempotency_keys_uq').on(t.scope, t.key),
    index('idempotency_keys_expiry_ix').on(t.expiresAt),
  ],
);
