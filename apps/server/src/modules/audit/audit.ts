import type { Principal } from '@roadside/auth';
import { schema, type Database } from '@roadside/database';

export interface RequestMeta {
  ip?: string | undefined;
  userAgent?: string | undefined;
  requestId?: string | undefined;
}

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
}

function actorOf(principal: Principal): { actorUserId: string | null; actorRole: string } {
  switch (principal.kind) {
    case 'user':
      return { actorUserId: principal.userId, actorRole: principal.role };
    case 'guest':
      return { actorUserId: null, actorRole: 'GUEST' };
    case 'system':
      return { actorUserId: null, actorRole: 'SYSTEM' };
  }
}

/**
 * Appends to audit_logs. Pass the same transaction as the change being audited, so the record
 * exists if and only if the change committed.
 */
export async function recordAudit(
  db: Database,
  principal: Principal,
  entry: AuditEntry,
  meta: RequestMeta = {},
) {
  await db.insert(schema.auditLogs).values({
    ...actorOf(principal),
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    before: entry.before ?? null,
    after: entry.after ?? null,
    ip: meta.ip ?? null,
    userAgent: meta.userAgent ?? null,
    requestId: meta.requestId ?? null,
  });
}
