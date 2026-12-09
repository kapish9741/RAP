import { can, type Principal } from '@roadside/auth';
import type { ComplaintView } from '@roadside/contracts';
import { and, desc, eq, isNull, schema, sql, type Database } from '@roadside/database';

import { AppError } from '../../errors.js';
import { rooms, type RealtimePublisher } from '../../infra/publisher.js';
import { recordAudit, type RequestMeta } from '../audit/audit.js';
import { loadBookingFor } from '../bookings/bookings.js';

/** One review per booking, after the job is done; the mechanic's rating is recomputed in the same transaction. */
export async function createReview(
  db: Database,
  principal: Principal,
  bookingId: string,
  input: { rating: number; comment?: string | null | undefined },
) {
  const l = await loadBookingFor(db, principal, bookingId);
  const scope = {
    participantUserIds: l.request.customerUserId ? [l.request.customerUserId] : [],
    serviceRequestId: l.request.id,
  };
  if (l.relation !== 'CUSTOMER' || !can(principal, 'review:create', scope))
    throw new AppError('FORBIDDEN', 'Only the customer can review this job');
  if (!['COMPLETED', 'CLOSED'].includes(l.booking.status))
    throw new AppError('STATE_CONFLICT', 'You can review after the job is complete');
  await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(schema.reviews)
      .values({
        bookingId,
        mechanicId: l.booking.mechanicId,
        ...(principal.kind === 'guest'
          ? { authorGuestId: principal.guestContactId }
          : { authorUserId: l.request.customerUserId }),
        rating: input.rating,
        comment: input.comment ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: schema.reviews.id });
    if (inserted.length === 0) throw new AppError('CONFLICT', 'You already reviewed this job');
    await recomputeRating(tx, l.booking.mechanicId);
  });
}

export async function recomputeRating(tx: Database, mechanicId: string) {
  const [agg] = await tx
    .select({
      avg: sql<string>`coalesce(round(avg(${schema.reviews.rating}), 2), 0)`,
      n: sql<number>`count(*)::int`,
    })
    .from(schema.reviews)
    .where(and(eq(schema.reviews.mechanicId, mechanicId), isNull(schema.reviews.hiddenAt)));
  await tx
    .update(schema.mechanicProfiles)
    .set({ ratingAvg: agg!.avg, ratingCount: agg!.n })
    .where(eq(schema.mechanicProfiles.id, mechanicId));
}

function complaintView(
  c: typeof schema.complaints.$inferSelect,
  raisedBy: ComplaintView['raisedBy'],
): ComplaintView {
  return {
    id: c.id,
    bookingId: c.bookingId,
    category: c.category,
    description: c.description,
    status: c.status,
    resolution: c.resolution,
    raisedBy,
    createdAt: c.createdAt.toISOString(),
  };
}

export async function createComplaint(
  deps: { db: Database; publisher: RealtimePublisher },
  principal: Principal,
  bookingId: string,
  input: { category: string; description: string },
): Promise<ComplaintView> {
  const l = await loadBookingFor(deps.db, principal, bookingId);
  if (!can(principal, 'complaint:create')) throw new AppError('FORBIDDEN', 'Not allowed');
  const [row] = await deps.db
    .insert(schema.complaints)
    .values({
      bookingId,
      ...(principal.kind === 'guest'
        ? { raisedByGuestId: principal.guestContactId }
        : { raisedByUserId: principal.kind === 'user' ? principal.userId : null }),
      category: input.category,
      description: input.description,
    })
    .returning();
  deps.publisher.toRoom(rooms.admin, 'admin:alert', { kind: 'COMPLAINT', bookingId });
  return complaintView(
    row!,
    l.relation === 'MECHANIC' ? 'MECHANIC' : principal.kind === 'guest' ? 'GUEST' : 'CUSTOMER',
  );
}

export async function listComplaints(db: Database, status?: string): Promise<ComplaintView[]> {
  const rows = await db
    .select()
    .from(schema.complaints)
    .where(status ? eq(schema.complaints.status, status as 'OPEN') : undefined)
    .orderBy(desc(schema.complaints.createdAt))
    .limit(200);
  const mechanics = new Set(
    (await db.select({ userId: schema.mechanicProfiles.userId }).from(schema.mechanicProfiles)).map(
      (m) => m.userId,
    ),
  );
  return rows.map((c) =>
    complaintView(
      c,
      c.raisedByGuestId
        ? 'GUEST'
        : c.raisedByUserId && mechanics.has(c.raisedByUserId)
          ? 'MECHANIC'
          : 'CUSTOMER',
    ),
  );
}

export async function resolveComplaint(
  db: Database,
  admin: Extract<Principal, { kind: 'user' }>,
  complaintId: string,
  input: { status: 'IN_REVIEW' | 'RESOLVED' | 'REJECTED'; resolution?: string | null | undefined },
  meta: RequestMeta,
) {
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(schema.complaints)
      .where(eq(schema.complaints.id, complaintId));
    if (!before) throw new AppError('NOT_FOUND', 'Complaint not found');
    if (input.status !== 'IN_REVIEW' && !input.resolution)
      throw new AppError('VALIDATION', 'Add a resolution note');
    await tx
      .update(schema.complaints)
      .set({
        status: input.status,
        resolution: input.resolution ?? before.resolution,
        assignedAdminId: admin.userId,
        resolvedAt: input.status === 'IN_REVIEW' ? null : new Date(),
      })
      .where(eq(schema.complaints.id, complaintId));
    await recordAudit(
      tx,
      admin,
      {
        action: 'complaint.updated',
        entityType: 'complaint',
        entityId: complaintId,
        before: { status: before.status },
        after: input,
      },
      meta,
    );
  });
}
