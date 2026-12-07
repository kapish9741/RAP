import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { users } from './auth.js';
import { id } from './columns.js';

/**
 * Append-only (forbid_mutation trigger). Records every admin action, verification decision,
 * manual assignment, price change and payment confirmation (architecture §12).
 * Append-only tables have created_at only: rows are never updated.
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id'),
    before: jsonb('before'),
    after: jsonb('after'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    requestId: text('request_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_entity_ix').on(t.entityType, t.entityId),
    index('audit_logs_actor_ix').on(t.actorUserId, t.createdAt),
    index('audit_logs_created_ix').on(t.createdAt),
  ],
);
