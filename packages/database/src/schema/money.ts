import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from './auth.js';
import { id, timestamps } from './columns.js';
import { bookings } from './dispatch.js';
import {
  actorType,
  complaintStatus,
  ledgerKind,
  paymentMethod,
  paymentStatus,
  quotationItemKind,
  quotationStatus,
  rejectionOutcome,
} from './enums.js';
import { guestContacts } from './guests.js';
import { mechanicProfiles } from './people.js';

export const quotations = pgTable(
  'quotations',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    versionNo: smallint('version_no').notNull(),
    status: quotationStatus('status').notNull().default('SUBMITTED'),
    subtotalPaise: bigint('subtotal_paise', { mode: 'number' }).notNull(),
    totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
    note: text('note'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    rejectionOutcome: rejectionOutcome('rejection_outcome'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('quotations_version_uq').on(t.bookingId, t.versionNo),
    // At most one open quote per booking at a time.
    uniqueIndex('quotations_one_open_uq')
      .on(t.bookingId)
      .where(sql`${t.status} = 'SUBMITTED'`),
    check('quotations_total_ck', sql`${t.totalPaise} >= 0 AND ${t.subtotalPaise} >= 0`),
  ],
);

export const quotationItems = pgTable(
  'quotation_items',
  {
    id: id(),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotations.id, { onDelete: 'cascade' }),
    kind: quotationItemKind('kind').notNull(),
    description: text('description').notNull(),
    quantity: integer('quantity').notNull(),
    unitPricePaise: bigint('unit_price_paise', { mode: 'number' }).notNull(),
    lineTotalPaise: bigint('line_total_paise', { mode: 'number' }).notNull(),
    ...timestamps,
  },
  (t) => [
    index('quotation_items_quote_ix').on(t.quotationId),
    check('quotation_items_qty_ck', sql`${t.quantity} > 0 AND ${t.unitPricePaise} >= 0`),
    check(
      'quotation_items_total_ck',
      sql`${t.lineTotalPaise} = ${t.quantity} * ${t.unitPricePaise}`,
    ),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    method: paymentMethod('method'),
    status: paymentStatus('status').notNull().default('PENDING'),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    /** What the mechanic said they received (may differ from amount → DISPUTED). */
    recordedAmountPaise: bigint('recorded_amount_paise', { mode: 'number' }),
    /** Snapshot of every line the amount is made of. */
    breakdown: jsonb('breakdown').notNull(),
    upiReference: text('upi_reference'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    autoConfirmed: boolean('auto_confirmed').notNull().default(false),
    provider: text('provider'),
    providerPaymentId: text('provider_payment_id'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('payments_one_live_uq')
      .on(t.bookingId)
      .where(sql`${t.status} NOT IN ('FAILED', 'REFUNDED')`),
    uniqueIndex('payments_provider_uq').on(t.provider, t.providerPaymentId),
    check('payments_amount_ck', sql`${t.amountPaise} >= 0`),
    index('payments_status_ix').on(t.status),
  ],
);

export const paymentEvents = pgTable(
  'payment_events',
  {
    id: id(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id),
    fromStatus: paymentStatus('from_status'),
    toStatus: paymentStatus('to_status').notNull(),
    actorType: actorType('actor_type').notNull(),
    actorId: uuid('actor_id'),
    reason: text('reason'),
    payload: jsonb('payload'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('payment_events_payment_ix').on(t.paymentId, t.createdAt)],
);

/** Append-only. Positive = mechanic owes the platform; negative = platform received. */
export const mechanicLedgerEntries = pgTable(
  'mechanic_ledger_entries',
  {
    id: id(),
    mechanicId: uuid('mechanic_id')
      .notNull()
      .references(() => mechanicProfiles.id),
    bookingId: uuid('booking_id').references(() => bookings.id),
    paymentId: uuid('payment_id').references(() => payments.id),
    kind: ledgerKind('kind').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    memo: text('memo'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Commission is posted once per payment even if the settling job retries.
    uniqueIndex('ledger_commission_once_uq')
      .on(t.paymentId, t.kind)
      .where(sql`${t.kind} = 'COMMISSION_DUE'`),
    index('ledger_mechanic_ix').on(t.mechanicId, t.createdAt),
  ],
);

export const reviews = pgTable(
  'reviews',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id)
      .unique('reviews_booking_uq'),
    mechanicId: uuid('mechanic_id')
      .notNull()
      .references(() => mechanicProfiles.id),
    authorUserId: uuid('author_user_id').references(() => users.id),
    authorGuestId: uuid('author_guest_id').references(() => guestContacts.id),
    rating: smallint('rating').notNull(),
    comment: text('comment'),
    hiddenAt: timestamp('hidden_at', { withTimezone: true }),
    hiddenBy: uuid('hidden_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    check('reviews_rating_ck', sql`${t.rating} BETWEEN 1 AND 5`),
    check('reviews_author_ck', sql`num_nonnulls(${t.authorUserId}, ${t.authorGuestId}) = 1`),
    index('reviews_mechanic_ix').on(t.mechanicId),
  ],
);

export const complaints = pgTable(
  'complaints',
  {
    id: id(),
    bookingId: uuid('booking_id').references(() => bookings.id),
    raisedByUserId: uuid('raised_by_user_id').references(() => users.id),
    raisedByGuestId: uuid('raised_by_guest_id').references(() => guestContacts.id),
    category: text('category').notNull(),
    description: text('description').notNull(),
    status: complaintStatus('status').notNull().default('OPEN'),
    assignedAdminId: uuid('assigned_admin_id').references(() => users.id),
    resolution: text('resolution'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    check('complaints_author_ck', sql`num_nonnulls(${t.raisedByUserId}, ${t.raisedByGuestId}) = 1`),
    index('complaints_status_ix').on(t.status, t.createdAt),
  ],
);
