import { can, type Principal } from '@roadside/auth';
import type { BookingCustomerView, BookingMechanicView } from '@roadside/contracts';
import {
  ACTIVE_BOOKING_STATUSES,
  DEFAULT_DISPATCH_SETTINGS,
  arrivalCheck,
  bookingMachine,
  canMarkUnreachable,
  checkPin,
  customerCancellationFee,
  type BookingEvent,
  type BookingStatus,
} from '@roadside/domain';
import { and, desc, eq, inArray, schema, sql, type Database } from '@roadside/database';

import { AppError } from '../../errors.js';
import { rooms } from '../../infra/publisher.js';
import type { OfferDeps } from '../dispatch/offers.js';
import { openPayment } from '../money/payments.js';
import { enqueuePush } from '../push/push.js';
import { loadDispatchSettings } from '../settings/settings.js';
import { SYSTEM, recordBookingEvent, recordRequestEvent } from '../shared/events.js';
import { customerBookingView, mechanicBookingView, mechanicLivePosition } from './views.js';

type BookingRow = typeof schema.bookings.$inferSelect;
type RequestRow = typeof schema.serviceRequests.$inferSelect;
export type BookingDeps = OfferDeps;

interface Loaded {
  booking: BookingRow;
  request: RequestRow;
  mechanicUserId: string;
  /** The caller's relationship to this booking (not their account role). */
  relation: 'CUSTOMER' | 'MECHANIC' | 'ADMIN';
}

/** Loads a booking and works out the caller's relationship to it; strangers get NOT_FOUND. */
export async function loadBookingFor(
  db: Database,
  principal: Principal,
  bookingId: string,
): Promise<Loaded> {
  const [row] = await db
    .select({
      booking: schema.bookings,
      request: schema.serviceRequests,
      mechanicUserId: schema.mechanicProfiles.userId,
    })
    .from(schema.bookings)
    .innerJoin(
      schema.serviceRequests,
      eq(schema.serviceRequests.id, schema.bookings.serviceRequestId),
    )
    .innerJoin(schema.mechanicProfiles, eq(schema.mechanicProfiles.id, schema.bookings.mechanicId))
    .where(eq(schema.bookings.id, bookingId));
  if (!row) throw new AppError('NOT_FOUND', 'Booking not found');
  const participants = [
    row.mechanicUserId,
    ...(row.request.customerUserId ? [row.request.customerUserId] : []),
  ];
  if (
    !can(principal, 'booking:read', {
      participantUserIds: participants,
      serviceRequestId: row.request.id,
    })
  ) {
    throw new AppError('NOT_FOUND', 'Booking not found');
  }
  const relation =
    principal.kind === 'user' && principal.userId === row.mechanicUserId
      ? 'MECHANIC'
      : principal.kind === 'user' && can(principal, 'admin:dashboard')
        ? 'ADMIN'
        : 'CUSTOMER';
  return { ...row, relation };
}

export async function bookingViewFor(
  deps: BookingDeps,
  principal: Principal,
  bookingId: string,
): Promise<
  | { relation: 'CUSTOMER'; view: BookingCustomerView }
  | { relation: 'MECHANIC' | 'ADMIN'; view: BookingMechanicView }
> {
  const l = await loadBookingFor(deps.db, principal, bookingId);
  return l.relation === 'CUSTOMER'
    ? { relation: 'CUSTOMER', view: await customerBookingView(deps, l.booking, l.request) }
    : { relation: l.relation, view: await mechanicBookingView(deps, l.booking, l.request) };
}

/**
 * The mechanic's current job: an active booking, or else a completed one whose payment they still
 * have to record (so the app can show the payment form right after completion).
 */
export async function activeBookingForMechanic(
  deps: BookingDeps,
  userId: string,
): Promise<BookingMechanicView | null> {
  const [row] = await deps.db
    .select({ booking: schema.bookings, request: schema.serviceRequests })
    .from(schema.bookings)
    .innerJoin(schema.mechanicProfiles, eq(schema.mechanicProfiles.id, schema.bookings.mechanicId))
    .innerJoin(
      schema.serviceRequests,
      eq(schema.serviceRequests.id, schema.bookings.serviceRequestId),
    )
    .where(
      and(
        eq(schema.mechanicProfiles.userId, userId),
        inArray(schema.bookings.status, [...ACTIVE_BOOKING_STATUSES]),
      ),
    )
    .orderBy(desc(schema.bookings.createdAt))
    .limit(1);
  if (row) return mechanicBookingView(deps, row.booking, row.request);
  const [unpaid] = await deps.db
    .select({ booking: schema.bookings, request: schema.serviceRequests })
    .from(schema.bookings)
    .innerJoin(schema.mechanicProfiles, eq(schema.mechanicProfiles.id, schema.bookings.mechanicId))
    .innerJoin(
      schema.serviceRequests,
      eq(schema.serviceRequests.id, schema.bookings.serviceRequestId),
    )
    .innerJoin(schema.payments, eq(schema.payments.bookingId, schema.bookings.id))
    .where(
      and(
        eq(schema.mechanicProfiles.userId, userId),
        eq(schema.bookings.status, 'COMPLETED'),
        eq(schema.payments.status, 'PENDING'),
      ),
    )
    .orderBy(desc(schema.bookings.createdAt))
    .limit(1);
  return unpaid ? mechanicBookingView(deps, unpaid.booking, unpaid.request) : null;
}

const timestampFor: Partial<Record<BookingStatus, keyof BookingRow>> = {
  EN_ROUTE: 'enRouteAt',
  ARRIVED: 'arrivedAt',
  IN_SERVICE: 'serviceStartedAt',
  VEHICLE_LOADED: 'serviceStartedAt',
  COMPLETED: 'completedAt',
  CLOSED: 'closedAt',
  CANCELLED_BY_CUSTOMER: 'cancelledAt',
  CANCELLED_BY_MECHANIC: 'cancelledAt',
  CANCELLED_BY_ADMIN: 'cancelledAt',
  CUSTOMER_UNREACHABLE: 'cancelledAt',
};

/** Ends the request's "live" state so the customer can ask for help again; guest tokens lapse in 24 h. */
async function finishRequest(tx: Database, requestId: string) {
  await tx
    .update(schema.serviceRequests)
    .set({ isActive: false, closedAt: sql`now()` })
    .where(eq(schema.serviceRequests.id, requestId));
  await tx
    .update(schema.guestAccessTokens)
    .set({ expiresAt: sql`now() + interval '24 hours'` })
    .where(eq(schema.guestAccessTokens.serviceRequestId, requestId));
}

/**
 * Moves a booking along, conditionally on its current status, with the event row and side
 * effects in one transaction. Returns the updated row.
 */
async function applyTransition(
  tx: Database,
  l: Loaded,
  to: BookingStatus,
  principal: Principal,
  extra: Partial<typeof schema.bookings.$inferInsert> = {},
  reason?: string | null,
): Promise<BookingRow> {
  const stamp = timestampFor[to];
  const [updated] = await tx
    .update(schema.bookings)
    .set({ status: to, ...(stamp ? { [stamp]: sql`now()` } : {}), ...extra })
    .where(and(eq(schema.bookings.id, l.booking.id), eq(schema.bookings.status, l.booking.status)))
    .returning();
  if (!updated)
    throw new AppError('STATE_CONFLICT', 'The booking changed meanwhile; refresh and try again');
  await recordBookingEvent(tx, {
    bookingId: l.booking.id,
    from: l.booking.status,
    to,
    principal,
    reason: reason ?? null,
  });
  return updated;
}

/** Status changes go to the booking room (guests included) and the customer's own room. */
function notifyCustomer(
  deps: BookingDeps,
  request: RequestRow,
  bookingId: string,
  status: BookingStatus,
) {
  const payload = { bookingId, requestId: request.id, status };
  deps.publisher.toRoom(rooms.booking(bookingId), 'booking:status', payload);
  if (request.customerUserId)
    deps.publisher.toRoom(rooms.user(request.customerUserId), 'booking:status', payload);
}

function customerTarget(request: RequestRow) {
  return request.customerUserId
    ? { userId: request.customerUserId }
    : { guestContactId: request.guestContactId! };
}

/** Mechanic-driven steps (travel, arrive, towing legs, complete, unreachable). */
export async function mechanicTransition(
  deps: BookingDeps,
  principal: Extract<Principal, { kind: 'user' }>,
  bookingId: string,
  event: Extract<
    BookingEvent,
    'START_TRAVEL' | 'ARRIVE' | 'START_TRANSIT' | 'DELIVER' | 'COMPLETE' | 'MARK_UNREACHABLE'
  >,
): Promise<BookingMechanicView> {
  const l = await loadBookingFor(deps.db, principal, bookingId);
  if (
    l.relation !== 'MECHANIC' ||
    !can(principal, 'booking:transition', { participantUserIds: [l.mechanicUserId] })
  ) {
    throw new AppError('FORBIDDEN', 'Only the assigned mechanic can update this job');
  }
  if ((event === 'START_TRANSIT' || event === 'DELIVER') && l.booking.kind !== 'TOWING') {
    throw new AppError('STATE_CONFLICT', 'Only towing jobs go to a garage');
  }
  const to = bookingMachine.next(l.booking.status, event, 'MECHANIC');
  const extra: Partial<typeof schema.bookings.$inferInsert> = {};

  if (event === 'ARRIVE' || event === 'DELIVER') {
    const target = event === 'ARRIVE' ? l.request.pickupLocation : l.request.dropoffLocation;
    const fix = await mechanicLivePosition(deps.redis, l.booking.mechanicId);
    const check = arrivalCheck(fix, target ?? l.request.pickupLocation);
    if (check.geoUnverified) extra.geoUnverified = true;
  }
  if (event === 'COMPLETE') {
    const [open] = await deps.db
      .select({ id: schema.quotations.id })
      .from(schema.quotations)
      .where(
        and(
          eq(schema.quotations.bookingId, l.booking.id),
          eq(schema.quotations.status, 'SUBMITTED'),
          sql`${schema.quotations.expiresAt} > now()`,
        ),
      );
    if (open)
      throw new AppError(
        'STATE_CONFLICT',
        'Wait for the customer to answer your quote (or withdraw it)',
      );
  }
  if (event === 'MARK_UNREACHABLE' && !canMarkUnreachable(l.booking.arrivedAt, new Date())) {
    throw new AppError(
      'STATE_CONFLICT',
      'Wait at least 10 minutes after arriving and try calling the customer',
    );
  }

  const updated = await deps.db.transaction(async (tx) => {
    const row = await applyTransition(tx, l, to, principal, extra);
    if (to === 'COMPLETED' || to === 'CUSTOMER_UNREACHABLE') await finishRequest(tx, l.request.id);
    if (to === 'COMPLETED') await openPayment(tx, row, l.request, principal);
    if (to === 'EN_ROUTE') {
      // Watches for the mechanic going silent mid-job (architecture §13.2).
      await deps.jobs.enqueue(
        'booking.watchdog',
        { bookingId: row.id },
        { tx, startAfterSeconds: 120, singletonKey: `watchdog:${row.id}` },
      );
    }
    if (to === 'ARRIVED' || to === 'COMPLETED') {
      await enqueuePush(deps.jobs, tx, {
        target: customerTarget(l.request),
        kind: to === 'ARRIVED' ? 'MECHANIC_ARRIVED' : 'BOOKING_COMPLETED',
        url: `/request/${l.request.id}`,
        dedupeKey: `${to}:${row.id}`,
      });
    }
    if (to === 'CUSTOMER_UNREACHABLE') {
      // Visit fee is owed but not enforceable in the cash pilot; admin follows up (§9).
      const [rule] = await tx
        .select()
        .from(schema.pricingRules)
        .where(eq(schema.pricingRules.id, l.request.pricingRuleId));
      await tx
        .update(schema.bookings)
        .set({ cancellationFeePaise: rule?.visitFeePaise ?? 0 })
        .where(eq(schema.bookings.id, row.id));
    }
    return row;
  });

  notifyCustomer(deps, l.request, updated.id, updated.status);
  if (to === 'CUSTOMER_UNREACHABLE')
    deps.publisher.toRoom(rooms.admin, 'admin:alert', { kind: 'CUSTOMER_UNREACHABLE', bookingId });
  return mechanicBookingView(deps, updated, l.request);
}

/**
 * The customer reads the 4-digit PIN to the mechanic, who enters it to start work. Wrong attempts
 * are committed before the error is returned, so retries can't reset the count.
 */
export async function enterPin(
  deps: BookingDeps,
  principal: Extract<Principal, { kind: 'user' }>,
  bookingId: string,
  pin: string,
): Promise<BookingMechanicView> {
  const l = await loadBookingFor(deps.db, principal, bookingId);
  if (l.relation !== 'MECHANIC')
    throw new AppError('FORBIDDEN', 'Only the assigned mechanic can start the job');
  if (l.booking.status !== 'ARRIVED')
    throw new AppError('STATE_CONFLICT', 'Mark yourself as arrived first');

  const result = checkPin(pin, {
    startPin: l.booking.startPin,
    pinAttempts: l.booking.pinAttempts,
    pinLocked: l.booking.pinLockedAt !== null,
  });
  if (!result.ok) {
    if (result.reason === 'LOCKED')
      throw new AppError('PIN_LOCKED', 'Too many wrong PINs. Support has been alerted.');
    await deps.db
      .update(schema.bookings)
      .set({
        pinAttempts: sql`${schema.bookings.pinAttempts} + 1`,
        ...(result.nowLocked ? { pinLockedAt: sql`now()` } : {}),
      })
      .where(eq(schema.bookings.id, bookingId));
    if (result.nowLocked) {
      deps.publisher.toRoom(rooms.admin, 'admin:alert', { kind: 'PIN_LOCKED', bookingId });
      throw new AppError('PIN_LOCKED', 'Too many wrong PINs. Support has been alerted.');
    }
    throw new AppError('PIN_INCORRECT', 'That PIN is not right', {
      pin: [`attemptsLeft:${result.attemptsLeft}`],
    });
  }

  const to = bookingMachine.next(
    'ARRIVED',
    l.booking.kind === 'TOWING' ? 'LOAD_VEHICLE' : 'START_SERVICE',
    'MECHANIC',
  );
  const updated = await deps.db.transaction((tx) =>
    applyTransition(tx, l, to, principal, { pinVerifiedAt: new Date() }),
  );
  notifyCustomer(deps, l.request, updated.id, updated.status);
  return mechanicBookingView(deps, updated, l.request);
}

export async function cancelByCustomer(
  deps: BookingDeps,
  principal: Principal,
  bookingId: string,
  reason: string,
) {
  const l = await loadBookingFor(deps.db, principal, bookingId);
  if (
    l.relation !== 'CUSTOMER' ||
    !can(principal, 'booking:cancel', {
      participantUserIds: l.request.customerUserId ? [l.request.customerUserId] : [],
      serviceRequestId: l.request.id,
    })
  ) {
    throw new AppError('FORBIDDEN', 'Not allowed');
  }
  const actor = principal.kind === 'guest' ? 'GUEST' : 'CUSTOMER';
  const to = bookingMachine.next(l.booking.status, 'CANCEL_BY_CUSTOMER', actor);
  const [rule] = await deps.db
    .select()
    .from(schema.pricingRules)
    .where(eq(schema.pricingRules.id, l.request.pricingRuleId));
  const fee = rule ? customerCancellationFee(l.booking, rule, new Date()) : 0;
  const updated = await deps.db.transaction(async (tx) => {
    const row = await applyTransition(
      tx,
      l,
      to,
      principal,
      { cancelReason: reason, cancellationFeePaise: fee },
      reason,
    );
    await finishRequest(tx, l.request.id);
    return row;
  });
  deps.publisher.toRoom(rooms.user(l.mechanicUserId), 'booking:status', {
    bookingId,
    status: updated.status,
  });
  return customerBookingView(deps, updated, l.request);
}

/**
 * The mechanic backs out before service starts. The request goes back to SEARCHING as a new
 * dispatch attempt that excludes this mechanic (architecture §4.1), unless the attempt budget
 * is spent, in which case the customer sees NO_MECHANIC_FOUND and admin is alerted.
 */
export async function cancelByMechanic(
  deps: BookingDeps,
  principal: Extract<Principal, { kind: 'user' }>,
  bookingId: string,
  reason: string,
): Promise<void> {
  const l = await loadBookingFor(deps.db, principal, bookingId);
  if (l.relation !== 'MECHANIC')
    throw new AppError('FORBIDDEN', 'Only the assigned mechanic can cancel here');
  const to = bookingMachine.next(l.booking.status, 'CANCEL_BY_MECHANIC', 'MECHANIC');
  const settings = await loadDispatchSettings(deps.db).catch(() => DEFAULT_DISPATCH_SETTINGS);
  let redispatched = false;

  await deps.db.transaction(async (tx) => {
    await applyTransition(tx, l, to, principal, { cancelReason: reason }, reason);
    const [req] = await tx
      .select()
      .from(schema.serviceRequests)
      .where(eq(schema.serviceRequests.id, l.request.id))
      .for('update');
    if (req!.dispatchAttempt <= settings.maxRedispatchAttempts) {
      const attempt = req!.dispatchAttempt + 1;
      await tx
        .update(schema.serviceRequests)
        .set({
          status: 'SEARCHING',
          dispatchAttempt: attempt,
          searchStartedAt: sql`now()`,
          currentRadiusM: null,
          assignedAt: null,
        })
        .where(eq(schema.serviceRequests.id, req!.id));
      await recordRequestEvent(tx, {
        requestId: req!.id,
        from: 'ASSIGNED',
        to: 'SEARCHING',
        principal: SYSTEM,
        reason: 'mechanic_cancelled',
      });
      await deps.jobs.enqueue(
        'dispatch.round',
        { requestId: req!.id, attempt, afterRound: 0 },
        { tx },
      );
      redispatched = true;
    } else {
      await tx
        .update(schema.serviceRequests)
        .set({ status: 'NO_MECHANIC_FOUND', isActive: false, closedAt: sql`now()` })
        .where(eq(schema.serviceRequests.id, req!.id));
      await recordRequestEvent(tx, {
        requestId: req!.id,
        from: 'ASSIGNED',
        to: 'NO_MECHANIC_FOUND',
        principal: SYSTEM,
        reason: 'redispatch_limit',
      });
    }
  });

  if (l.request.customerUserId) {
    deps.publisher.toRoom(rooms.user(l.request.customerUserId), 'request:status', {
      requestId: l.request.id,
      status: redispatched ? 'SEARCHING' : 'NO_MECHANIC_FOUND',
    });
  }
  deps.publisher.toRoom(rooms.admin, 'admin:alert', {
    kind: 'MECHANIC_CANCELLED',
    bookingId,
    redispatched,
  });
}
