import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { users } from './auth.js';
import { id, timestamps } from './columns.js';
import { locale } from './enums.js';
import { guestContacts } from './guests.js';

/** One row per browser/device (ADR-0008). 404/410 from the push service revokes it. */
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: id(),
    userId: uuid('user_id').references(() => users.id),
    guestContactId: uuid('guest_contact_id').references(() => guestContacts.id),
    endpoint: text('endpoint').notNull().unique('push_subscriptions_endpoint_uq'),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    userAgent: text('user_agent'),
    locale: locale('locale').notNull().default('en'),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    failureCount: integer('failure_count').notNull().default(0),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    check('push_subscriptions_owner_ck', sql`num_nonnulls(${t.userId}, ${t.guestContactId}) = 1`),
    index('push_subscriptions_user_ix')
      .on(t.userId)
      .where(sql`${t.revokedAt} IS NULL`),
    index('push_subscriptions_guest_ix')
      .on(t.guestContactId)
      .where(sql`${t.revokedAt} IS NULL`),
  ],
);
