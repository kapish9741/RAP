import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { users } from './auth.js';
import { id, timestamps } from './columns.js';

export const guestContacts = pgTable(
  'guest_contacts',
  {
    id: id(),
    name: text('name').notNull(),
    phoneE164: text('phone_e164').notNull(),
    consentVersion: text('consent_version').notNull(),
    consentAt: timestamp('consent_at', { withTimezone: true }).notNull(),
    convertedUserId: uuid('converted_user_id').references(() => users.id),
    blockedAt: timestamp('blocked_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('guest_contacts_phone_ix').on(t.phoneE164),
    check('guest_contacts_phone_e164_ck', sql`${t.phoneE164} ~ '^\\+91[6-9][0-9]{9}$'`),
  ],
);

/**
 * Opaque guest tokens (ADR-0006). Only the SHA-256 hash is stored.
 * `service_request_id` gets its foreign key in Phase 4, when service_requests exists.
 */
export const guestAccessTokens = pgTable(
  'guest_access_tokens',
  {
    id: id(),
    guestContactId: uuid('guest_contact_id')
      .notNull()
      .references(() => guestContacts.id),
    serviceRequestId: uuid('service_request_id').notNull(),
    tokenHash: text('token_hash').notNull().unique('guest_access_tokens_token_hash_uq'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('guest_access_tokens_request_ix').on(t.serviceRequestId),
    check('guest_access_tokens_hash_ck', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
  ],
);
