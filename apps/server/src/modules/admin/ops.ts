import { randomInt } from 'node:crypto';

import type { Principal } from '@roadside/auth';
import { formatPin } from '@roadside/domain';
import {
  and,
  desc,
  eq,
  inArray,
  lt,
  schema,
  sql,
  type Database,
  type SQL,
} from '@roadside/database';

import { AppError } from '../../errors.js';
import { rooms } from '../../infra/publisher.js';
import { recordAudit, type RequestMeta } from '../audit/audit.js';
import { loadBookingFor, type BookingDeps } from '../bookings/bookings.js';
import { violatedConstraint } from '../requests/idempotency.js';
import { SYSTEM, recordBookingEvent, recordRequestEvent } from '../shared/events.js';
import { emailCustomer } from '../notifications/customer-email.js';

type Admin = Extract<Principal, { kind: 'user' }>;
const ACTIVE = sql.raw(
  `('ASSIGNED','EN_ROUTE','ARRIVED','IN_SERVICE','VEHICLE_LOADED','IN_TRANSIT_TO_GARAGE','DELIVERED')`,
);

/** Dashboard numbers. Simulated records are excluded unless asked for (always excluded in production). */
export async function overview(db: Database, includeSimulated: boolean) {
  const sim = includeSimulated ? sql`true` : sql`NOT is_simulated`;
  const one = async (q: SQL) => Number((await db.execute<{ n: number }>(q)).rows[0]?.n ?? 0);
  const [
    mechanicsOnline,
    searching,
    activeBookings,
    pendingVerifications,
    openComplaints,
    disputedPayments,
  ] = await Promise.all([
    one(
      sql`SELECT count(*)::int AS n FROM mechanic_presence_sessions s JOIN mechanic_profiles m ON m.id = s.mechanic_id WHERE s.offline_at IS NULL AND ${includeSimulated ? sql`true` : sql`NOT m.is_simulated`}`,
    ),
    one(
      sql`SELECT count(*)::int AS n FROM service_requests WHERE status IN ('CREATED','SEARCHING') AND ${sim}`,
    ),
    one(sql`SELECT count(*)::int AS n FROM bookings WHERE status IN ${ACTIVE} AND ${sim}`),
    one(
      sql`SELECT count(*)::int AS n FROM mechanic_profiles WHERE verification_status = 'SUBMITTED'`,
    ),
    one(sql`SELECT count(*)::int AS n FROM complaints WHERE status IN ('OPEN','IN_REVIEW')`),
    one(sql`SELECT count(*)::int AS n FROM payments WHERE status = 'DISPUTED'`),
  ]);
  const days = await db.execute<{
    day: string;
    requests: number;
    completed: number;
    no_mechanic: number;
  }>(sql`
    SELECT to_char(d::date, 'YYYY-MM-DD') AS day,
      (SELECT count(*)::int FROM service_requests r WHERE (r.created_at AT TIME ZONE 'Asia/Kolkata')::date = d::date AND ${sim}) AS requests,
      (SELECT count(*)::int FROM bookings b WHERE (b.completed_at AT TIME ZONE 'Asia/Kolkata')::date = d::date AND ${sim}) AS completed,
      (SELECT count(*)::int FROM service_requests r WHERE r.status = 'NO_MECHANIC_FOUND' AND (r.created_at AT TIME ZONE 'Asia/Kolkata')::date = d::date AND ${sim}) AS no_mechanic
    FROM generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - 6, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') d
    ORDER BY d`);
  const kpi = (
    await db.execute<{
      median: number | null;
      no_mech: number | null;
      acceptance: number | null;
      revenue: string;
    }>(sql`
      SELECT
        (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM assigned_at - created_at))
           FROM service_requests WHERE assigned_at IS NOT NULL AND created_at > now() - interval '30 days' AND ${sim}) AS median,
        (SELECT avg((status = 'NO_MECHANIC_FOUND')::int)::float FROM service_requests
           WHERE created_at > now() - interval '30 days' AND status NOT IN ('CREATED','SEARCHING') AND ${sim}) AS no_mech,
        (SELECT avg((status = 'ACCEPTED')::int)::float FROM dispatch_offers WHERE status <> 'PENDING' AND offered_at > now() - interval '30 days') AS acceptance,
        (SELECT coalesce(sum(p.amount_paise), 0) FROM payments p JOIN bookings b ON b.id = p.booking_id
           WHERE p.status = 'SETTLED' AND ${includeSimulated ? sql`true` : sql`NOT b.is_simulated`}) AS revenue`)
  ).rows[0]!;
  return {
    now: {
      mechanicsOnline,
      searching,
      activeBookings,
      pendingVerifications,
      openComplaints,
      disputedPayments,
    },
    last7Days: days.rows.map((r) => ({
      day: r.day,
      requests: r.requests,
      completed: r.completed,
      noMechanic: r.no_mechanic,
    })),
    kpis: {
      medianAssignSeconds: kpi.median === null ? null : Math.round(Number(kpi.median)),
      noMechanicRate: kpi.no_mech === null ? null : Number(kpi.no_mech),
      offerAcceptanceRate: kpi.acceptance === null ? null : Number(kpi.acceptance),
      settledRevenuePaise: Number(kpi.revenue),
    },
    includesSimulated: includeSimulated,
  };
}

export async function listBookings(
  db: Database,
  filter: { status?: string | undefined; before?: string | undefined; limit: number },
) {
  const conditions: SQL[] = [];
  if (filter.status) conditions.push(eq(schema.bookings.status, filter.status as 'ASSIGNED'));
  if (filter.before) conditions.push(lt(schema.bookings.id, filter.before));
  const rows = await db
    .select({
      b: schema.bookings,
      r: schema.serviceRequests,
      c: schema.serviceCategories,
      m: schema.mechanicProfiles,
    })
    .from(schema.bookings)
    .innerJoin(
      schema.serviceRequests,
      eq(schema.serviceRequests.id, schema.bookings.serviceRequestId),
    )
    .innerJoin(
      schema.serviceCategories,
      eq(schema.serviceCategories.id, schema.serviceRequests.categoryId),
    )
    .innerJoin(schema.mechanicProfiles, eq(schema.mechanicProfiles.id, schema.bookings.mechanicId))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(schema.bookings.id))
    .limit(filter.limit);
  return rows.map(({ b, r, c, m }) => ({
    id: b.id,
    requestId: r.id,
    status: b.status,
    kind: b.kind,
    categoryCode: c.code,
    customerName: r.contactName,
    mechanicName: m.displayName,
    createdAt: b.createdAt.toISOString(),
    isSimulated: b.isSimulated,
  }));
}

export async function requestsNeedingHelp(db: Database) {
  const rows = await db
    .select({ r: schema.serviceRequests, c: schema.serviceCategories })
    .from(schema.serviceRequests)
    .innerJoin(
      schema.serviceCategories,
      eq(schema.serviceCategories.id, schema.serviceRequests.categoryId),
    )
    .where(
      and(
        inArray(schema.serviceRequests.status, ['SEARCHING', 'NO_MECHANIC_FOUND']),
        sql`${schema.serviceRequests.createdAt} > now() - interval '24 hours'`,
      ),
    )
    .orderBy(desc(schema.serviceRequests.createdAt))
    .limit(100);
  return rows.map(({ r, c }) => ({
    id: r.id,
    status: r.status,
    categoryCode: c.code,
    vehicleType: r.vehicleType,
    contactName: r.contactName,
    contactPhoneE164: r.contactPhoneE164,
    landmark: r.landmark,
    pickup: r.pickupLocation,
    createdAt: r.createdAt.toISOString(),
    isSimulated: r.isSimulated,
  }));
}

/** Every event for a booking's request, offers, booking and payment, in time order. Audited read. */
export async function bookingTimeline(
  db: Database,
  admin: Admin,
  bookingId: string,
  meta: RequestMeta,
) {
  const [b] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, bookingId));
  if (!b) throw new AppError('NOT_FOUND', 'Booking not found');
  const [req, book, offers, pay] = await Promise.all([
    db
      .select()
      .from(schema.serviceRequestEvents)
      .where(eq(schema.serviceRequestEvents.serviceRequestId, b.serviceRequestId)),
    db.select().from(schema.bookingEvents).where(eq(schema.bookingEvents.bookingId, bookingId)),
    db
      .select()
      .from(schema.dispatchOffers)
      .where(eq(schema.dispatchOffers.serviceRequestId, b.serviceRequestId)),
    db
      .select({ e: schema.paymentEvents })
      .from(schema.paymentEvents)
      .innerJoin(schema.payments, eq(schema.payments.id, schema.paymentEvents.paymentId))
      .where(eq(schema.payments.bookingId, bookingId)),
  ]);
  await recordAudit(
    db,
    admin,
    { action: 'admin.booking.viewed', entityType: 'booking', entityId: bookingId },
    meta,
  );
  const events = [
    ...req.map((e) => ({
      scope: 'REQUEST' as const,
      status: e.toStatus,
      actorType: e.actorType,
      reason: e.reason,
      at: e.createdAt,
    })),
    ...book.map((e) => ({
      scope: 'BOOKING' as const,
      status: e.toStatus,
      actorType: e.actorType,
      reason: e.reason,
      at: e.createdAt,
    })),
    ...offers.map((o) => ({
      scope: 'OFFER' as const,
      status: `${o.status} (#${o.rank}, ${Math.round(o.distanceM)} m)`,
      actorType: 'SYSTEM',
      reason: o.rejectReason,
      at: o.respondedAt ?? o.offeredAt,
    })),
    ...pay.map(({ e }) => ({
      scope: 'PAYMENT' as const,
      status: e.toStatus,
      actorType: e.actorType,
      reason: e.reason,
      at: e.createdAt,
    })),
  ];
  return events
    .sort((a, b2) => a.at.getTime() - b2.at.getTime())
    .map((e) => ({ ...e, at: e.at.toISOString() }));
}

/** Approved mechanics who could take this request, nearest first, with whether they're online. */
export async function eligibleMechanics(
  deps: Pick<BookingDeps, 'db' | 'redis'>,
  requestId: string,
) {
  const [r] = await deps.db
    .select()
    .from(schema.serviceRequests)
    .where(eq(schema.serviceRequests.id, requestId));
  if (!r) throw new AppError('NOT_FOUND', 'Request not found');
  const point = sql`ST_SetSRID(ST_MakePoint(${r.pickupLocation.lng}, ${r.pickupLocation.lat}), 4326)::geography`;
  const rows = await deps.db.execute<{
    id: string;
    display_name: string;
    d: number | null;
    is_simulated: boolean;
  }>(sql`
    SELECT m.id, m.display_name, ST_Distance(coalesce(m.last_location, m.base_location), ${point}) AS d, m.is_simulated
    FROM mechanic_profiles m
    WHERE m.verification_status = 'APPROVED'
      AND EXISTS (SELECT 1 FROM mechanic_vehicle_types v WHERE v.mechanic_id = m.id AND v.vehicle_type = ${r.vehicleType})
      AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.mechanic_id = m.id AND b.status IN ${ACTIVE})
    ORDER BY d NULLS LAST LIMIT 30`);
  const online = await deps.redis
    .mget(rows.rows.map((m) => `p:${m.id}`))
    .catch(() => rows.rows.map(() => null));
  return rows.rows.map((m, i) => ({
    mechanicId: m.id,
    displayName: m.display_name,
    distanceM: m.d === null ? null : Math.round(Number(m.d)),
    online: online[i] !== null,
    isSimulated: m.is_simulated,
  }));
}

/** Admin assigns a mechanic directly (e.g. after NO_MECHANIC_FOUND, after phoning one). Audited. */
export async function manualAssign(
  deps: BookingDeps,
  admin: Admin,
  requestId: string,
  input: { mechanicId: string; reason: string },
  meta: RequestMeta,
) {
  const result = await deps.db.transaction(async (tx) => {
    const [req] = await tx
      .select()
      .from(schema.serviceRequests)
      .where(eq(schema.serviceRequests.id, requestId))
      .for('update');
    if (!req || (req.status !== 'SEARCHING' && req.status !== 'NO_MECHANIC_FOUND')) {
      throw new AppError('STATE_CONFLICT', 'Only searching or unassigned requests can be assigned');
    }
    const [mech] = await tx
      .select()
      .from(schema.mechanicProfiles)
      .where(eq(schema.mechanicProfiles.id, input.mechanicId));
    if (!mech || mech.verificationStatus !== 'APPROVED')
      throw new AppError('VALIDATION', 'Choose an approved mechanic');
    const [category] = await tx
      .select()
      .from(schema.serviceCategories)
      .where(eq(schema.serviceCategories.id, req.categoryId));
    try {
      await tx
        .update(schema.serviceRequests)
        .set({ status: 'ASSIGNED', isActive: true, closedAt: null, assignedAt: sql`now()` })
        .where(eq(schema.serviceRequests.id, requestId));
    } catch (error) {
      if (violatedConstraint(error)?.startsWith('service_requests_active'))
        throw new AppError(
          'ACTIVE_REQUEST_EXISTS',
          'This customer already has another live request',
        );
      throw error;
    }
    let booking: typeof schema.bookings.$inferSelect;
    try {
      const [row] = await tx
        .insert(schema.bookings)
        .values({
          serviceRequestId: requestId,
          mechanicId: mech.id,
          customerUserId: req.customerUserId,
          guestContactId: req.guestContactId,
          kind: category!.requiresTowing ? 'TOWING' : 'ROADSIDE',
          startPin: formatPin(randomInt(0, 10_000)),
          isSimulated: req.isSimulated,
        })
        .returning();
      booking = row!;
    } catch (error) {
      if (violatedConstraint(error) === 'bookings_active_mechanic_uq')
        throw new AppError('MECHANIC_BUSY', 'That mechanic is on another job');
      throw error;
    }
    await tx
      .update(schema.dispatchOffers)
      .set({ status: 'SUPERSEDED', respondedAt: sql`now()` })
      .where(
        and(
          eq(schema.dispatchOffers.serviceRequestId, requestId),
          eq(schema.dispatchOffers.status, 'PENDING'),
        ),
      );
    await recordRequestEvent(tx, {
      requestId,
      from: req.status,
      to: 'ASSIGNED',
      principal: admin,
      reason: input.reason,
      payload: { manual: true, mechanicId: mech.id },
    });
    await recordBookingEvent(tx, {
      bookingId: booking.id,
      from: null,
      to: 'ASSIGNED',
      principal: admin,
      reason: 'manual assignment',
    });
    await recordAudit(
      tx,
      admin,
      {
        action: 'booking.manual_assign',
        entityType: 'booking',
        entityId: booking.id,
        after: { requestId, ...input },
      },
      meta,
    );
    return { booking, mechanicUserId: mech.userId, customerUserId: req.customerUserId };
  });
  deps.publisher.toRoom(rooms.user(result.mechanicUserId), 'booking:status', {
    bookingId: result.booking.id,
    status: 'ASSIGNED',
  });
  deps.publisher.toRoom(rooms.request(requestId), 'request:status', {
    requestId,
    status: 'ASSIGNED',
    bookingId: result.booking.id,
  });
  if (result.customerUserId)
    deps.publisher.toRoom(rooms.user(result.customerUserId), 'request:status', {
      requestId,
      status: 'ASSIGNED',
      bookingId: result.booking.id,
    });
  return result.booking.id;
}

/** Admin cancels any non-terminal booking; optionally searches again (new attempt). Audited. */
export async function adminCancelBooking(
  deps: BookingDeps,
  admin: Admin,
  bookingId: string,
  input: { reason: string; redispatch: boolean },
  meta: RequestMeta,
) {
  const l = await loadBookingFor(deps.db, admin, bookingId);
  const { bookingMachine } = await import('@roadside/domain');
  const to = bookingMachine.next(l.booking.status, 'CANCEL_BY_ADMIN', 'ADMIN');
  const canRedispatch =
    input.redispatch && ['ASSIGNED', 'EN_ROUTE', 'ARRIVED'].includes(l.booking.status);
  await deps.db.transaction(async (tx) => {
    const [row] = await tx
      .update(schema.bookings)
      .set({ status: to, cancelledAt: sql`now()`, cancelReason: input.reason })
      .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.status, l.booking.status)))
      .returning();
    if (!row)
      throw new AppError('STATE_CONFLICT', 'The booking changed meanwhile; refresh and try again');
    await recordBookingEvent(tx, {
      bookingId,
      from: l.booking.status,
      to,
      principal: admin,
      reason: input.reason,
    });
    if (canRedispatch) {
      const attempt = l.request.dispatchAttempt + 1;
      await tx
        .update(schema.serviceRequests)
        .set({
          status: 'SEARCHING',
          dispatchAttempt: attempt,
          searchStartedAt: sql`now()`,
          currentRadiusM: null,
          assignedAt: null,
        })
        .where(eq(schema.serviceRequests.id, l.request.id));
      await recordRequestEvent(tx, {
        requestId: l.request.id,
        from: 'ASSIGNED',
        to: 'SEARCHING',
        principal: SYSTEM,
        reason: 'admin re-dispatch',
      });
      await deps.jobs.enqueue(
        'dispatch.round',
        { requestId: l.request.id, attempt, afterRound: 0 },
        { tx },
      );
    } else {
      await tx
        .update(schema.serviceRequests)
        .set({ isActive: false, closedAt: sql`now()` })
        .where(eq(schema.serviceRequests.id, l.request.id));
    }
    if (!canRedispatch) {
      await emailCustomer(deps, tx, {
        customerUserId: l.request.customerUserId,
        requestId: l.request.id,
        bookingId,
        template: 'booking.cancelled',
        dedupeKey: `email:cancelled:${bookingId}`,
        data: { reason: input.reason },
      });
    }
    await recordAudit(
      tx,
      admin,
      {
        action: 'booking.admin_cancel',
        entityType: 'booking',
        entityId: bookingId,
        before: { status: l.booking.status },
        after: { status: to, ...input },
      },
      meta,
    );
  });
  for (const room of [rooms.booking(bookingId), rooms.user(l.mechanicUserId)]) {
    deps.publisher.toRoom(room, 'booking:status', { bookingId, status: to });
  }
}
