import type { Principal } from '@roadside/auth';
import type {
  AdminMechanicDetail,
  AuditLogEntry,
  VerificationQueueItem,
} from '@roadside/contracts';
import { verificationMachine, type VerificationEvent } from '@roadside/domain';
import { and, asc, desc, eq, lt, schema, sql, type Database, type SQL } from '@roadside/database';
import type { Storage } from '@roadside/storage';

import { AppError } from '../../errors.js';
import { recordAudit, type RequestMeta } from '../audit/audit.js';
import { buildMechanicView } from './view.js';

interface Deps {
  db: Database;
  storage: Storage;
  /** Called after a suspension commits, to force the mechanic offline (presence lives in Phase 3). */
  onSuspended?: (mechanicId: string) => Promise<void>;
}

type AdminPrincipal = Extract<Principal, { kind: 'user' }>;
type Status = (typeof schema.mechanicProfiles.$inferSelect)['verificationStatus'];

export async function listVerificationQueue(
  db: Database,
  filter: { status?: Status | undefined; limit: number },
): Promise<VerificationQueueItem[]> {
  const docCount = sql<number>`(SELECT count(*)::int FROM mechanic_documents d WHERE d.mechanic_id = ${schema.mechanicProfiles.id})`;
  const where: SQL | undefined = filter.status
    ? eq(schema.mechanicProfiles.verificationStatus, filter.status)
    : undefined;
  const rows = await db
    .select({
      mechanicId: schema.mechanicProfiles.id,
      displayName: schema.mechanicProfiles.displayName,
      email: schema.users.email,
      phoneE164: schema.mechanicProfiles.phoneE164,
      verificationStatus: schema.mechanicProfiles.verificationStatus,
      submittedAt: schema.mechanicProfiles.submittedAt,
      documentCount: docCount,
      isSimulated: schema.mechanicProfiles.isSimulated,
    })
    .from(schema.mechanicProfiles)
    .innerJoin(schema.users, eq(schema.users.id, schema.mechanicProfiles.userId))
    .where(where)
    // Oldest submissions first: the queue is worked in order.
    .orderBy(asc(schema.mechanicProfiles.submittedAt), asc(schema.mechanicProfiles.createdAt))
    .limit(filter.limit);
  return rows.map((r) => ({ ...r, submittedAt: r.submittedAt?.toISOString() ?? null }));
}

async function loadRow(db: Database, mechanicId: string) {
  const [row] = await db
    .select({ profile: schema.mechanicProfiles, email: schema.users.email })
    .from(schema.mechanicProfiles)
    .innerJoin(schema.users, eq(schema.users.id, schema.mechanicProfiles.userId))
    .where(eq(schema.mechanicProfiles.id, mechanicId));
  if (!row) throw new AppError('NOT_FOUND', 'Mechanic not found');
  return row;
}

/** Admin data access is audited (architecture §12, DPDP). */
export async function getMechanicDetail(
  deps: Deps,
  admin: AdminPrincipal,
  mechanicId: string,
  meta: RequestMeta,
): Promise<AdminMechanicDetail> {
  const { profile, email } = await loadRow(deps.db, mechanicId);
  const view = await buildMechanicView(deps.db, deps.storage, profile);
  await recordAudit(
    deps.db,
    admin,
    { action: 'admin.mechanic.viewed', entityType: 'mechanic', entityId: mechanicId },
    meta,
  );
  return {
    ...view,
    email,
    userId: profile.userId,
    reviewedAt: profile.reviewedAt?.toISOString() ?? null,
    isFlagged: profile.isFlagged,
    isSimulated: profile.isSimulated,
  };
}

export async function documentSignedUrl(
  deps: Deps,
  admin: AdminPrincipal,
  mechanicId: string,
  documentId: string,
  meta: RequestMeta,
): Promise<{ url: string; expiresInSeconds: number }> {
  const [doc] = await deps.db
    .select()
    .from(schema.mechanicDocuments)
    .where(
      and(
        eq(schema.mechanicDocuments.id, documentId),
        eq(schema.mechanicDocuments.mechanicId, mechanicId),
      ),
    );
  if (!doc) throw new AppError('NOT_FOUND', 'Document not found');
  const expiresInSeconds = 300;
  const url = await deps.storage.signedReadUrl(doc.storageKey, expiresInSeconds);
  await recordAudit(
    deps.db,
    admin,
    {
      action: 'admin.document.viewed',
      entityType: 'mechanic_document',
      entityId: doc.id,
      after: { kind: doc.kind },
    },
    meta,
  );
  return { url, expiresInSeconds };
}

const auditAction: Record<VerificationEvent, string> = {
  SUBMIT: 'mechanic.submitted',
  APPROVE: 'mechanic.approved',
  REJECT: 'mechanic.rejected',
  SUSPEND: 'mechanic.suspended',
  REINSTATE: 'mechanic.reinstated',
};

/** Applies an admin verification decision atomically with its audit record. */
export async function decide(
  deps: Deps,
  admin: AdminPrincipal,
  mechanicId: string,
  event: Exclude<VerificationEvent, 'SUBMIT'>,
  reason: string | null,
  meta: RequestMeta,
): Promise<AdminMechanicDetail> {
  const { profile } = await loadRow(deps.db, mechanicId);
  const next = verificationMachine.next(profile.verificationStatus, event, 'ADMIN');
  if ((event === 'REJECT' || event === 'SUSPEND') && !reason) {
    throw new AppError('VALIDATION', 'A reason is required');
  }

  await deps.db.transaction(async (tx) => {
    const [updated] = await tx
      .update(schema.mechanicProfiles)
      .set({
        verificationStatus: next,
        reviewedAt: sql`now()`,
        reviewedBy: admin.userId,
        rejectionReason: event === 'REJECT' || event === 'SUSPEND' ? reason : null,
      })
      .where(
        and(
          eq(schema.mechanicProfiles.id, mechanicId),
          eq(schema.mechanicProfiles.verificationStatus, profile.verificationStatus),
        ),
      )
      .returning({ id: schema.mechanicProfiles.id });
    if (!updated)
      throw new AppError('STATE_CONFLICT', 'Status changed meanwhile; reload and try again');

    if (event === 'APPROVE' || event === 'REJECT') {
      await tx
        .update(schema.mechanicDocuments)
        .set({
          reviewStatus: event === 'APPROVE' ? 'ACCEPTED' : 'REJECTED',
          reviewedBy: admin.userId,
          reviewedAt: sql`now()`,
        })
        .where(
          and(
            eq(schema.mechanicDocuments.mechanicId, mechanicId),
            eq(schema.mechanicDocuments.reviewStatus, 'PENDING'),
          ),
        );
    }
    await recordAudit(
      tx,
      admin,
      {
        action: auditAction[event],
        entityType: 'mechanic',
        entityId: mechanicId,
        before: { status: profile.verificationStatus },
        after: { status: next, reason },
      },
      meta,
    );
  });

  if (event === 'SUSPEND') await deps.onSuspended?.(mechanicId);
  return getMechanicDetail(deps, admin, mechanicId, meta);
}

export async function listAuditLogs(
  db: Database,
  filter: {
    entityType?: string | undefined;
    entityId?: string | undefined;
    before?: string | undefined;
    limit: number;
  },
): Promise<{ items: AuditLogEntry[]; nextCursor: string | null }> {
  const conditions = [
    filter.entityType ? eq(schema.auditLogs.entityType, filter.entityType) : undefined,
    filter.entityId ? eq(schema.auditLogs.entityId, filter.entityId) : undefined,
    // UUID v7 ids sort by time, so the id doubles as a cursor.
    filter.before ? lt(schema.auditLogs.id, filter.before) : undefined,
  ].filter((c): c is SQL => c !== undefined);
  const rows = await db
    .select()
    .from(schema.auditLogs)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(schema.auditLogs.id))
    .limit(filter.limit + 1);
  const page = rows.slice(0, filter.limit);
  return {
    items: page.map((r) => ({
      id: r.id,
      actorUserId: r.actorUserId,
      actorRole: r.actorRole,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      before: r.before,
      after: r.after,
      createdAt: r.createdAt.toISOString(),
    })),
    nextCursor: rows.length > filter.limit ? (page.at(-1)?.id ?? null) : null,
  };
}
