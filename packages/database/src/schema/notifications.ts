import { index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { users } from './auth.js';
import { id, timestamps } from './columns.js';
import { bookings } from './dispatch.js';
import { notificationChannel, notificationStatus } from './enums.js';

/**
 * Delivery log (architecture §3.2). `dedupe_key` is unique, so a retried job never sends the same
 * message twice; the row records every attempt's outcome for support.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    channel: notificationChannel('channel').notNull(),
    template: text('template').notNull(),
    recipientUserId: uuid('recipient_user_id').references(() => users.id),
    toAddress: text('to_address'),
    bookingId: uuid('booking_id').references(() => bookings.id),
    status: notificationStatus('status').notNull().default('QUEUED'),
    attempts: integer('attempts').notNull().default(0),
    provider: text('provider'),
    providerMessageId: text('provider_message_id'),
    errorCode: text('error_code'),
    dedupeKey: text('dedupe_key').notNull().unique('notifications_dedupe_uq'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('notifications_status_ix').on(t.status, t.createdAt),
    index('notifications_booking_ix').on(t.bookingId),
  ],
);
