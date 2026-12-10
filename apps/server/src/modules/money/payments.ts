import { can, type Principal } from '@roadside/auth';
import type { PriceEstimate } from '@roadside/contracts';
import {
  AUTO_CONFIRM_AFTER_S,
  commissionOn,
  finalBill,
  paymentMachine,
  type PaymentEvent,
  type PaymentStatus,
} from '@roadside/domain';
import { and, desc, eq, schema, sql, type Database } from '@roadside/database';

import { AppError } from '../../errors.js';
import { rooms } from '../../infra/publisher.js';
import type { BookingDeps } from '../bookings/bookings.js';
import { loadBookingFor } from '../bookings/bookings.js';
import { recordAudit, type RequestMeta } from '../audit/audit.js';
import { enqueuePush } from '../push/push.js';
import { SYSTEM, actorOf, recordBookingEvent } from '../shared/events.js';
import { emailCustomer } from '../notifications/customer-email.js';
import { formatInr } from '@roadside/i18n';

type BookingRow = typeof schema.bookings.$inferSelect;
type RequestRow = typeof schema.serviceRequests.$inferSelect;
type PaymentRow = typeof schema.payments.$inferSelect;

/**
 * Called in the transaction that completes a booking: computes the final bill from the confirmed
 * estimate and approved quotes (or the visit fee alone) and opens a PENDING payment.
 */
export async function openPayment(
  tx: Database,
  booking: BookingRow,
  request: RequestRow,
  principal: Principal,
): Promise<void> {
  const estimate = request.priceEstimate as PriceEstimate;
  const approved = await tx
    .select({
      id: schema.quotations.id,
      totalPaise: schema.quotations.totalPaise,
      note: schema.quotations.note,
    })
    .from(schema.quotations)
    .where(
      and(eq(schema.quotations.bookingId, booking.id), eq(schema.quotations.status, 'APPROVED')),
    );
  const bill = finalBill({
    estimateLines: estimate.lines,
    visitFeePaise: estimate.visitFeePaise,
    visitFeeOnly: booking.billingMode === 'VISIT_FEE_ONLY',
    approvedQuotes: approved,
  });
  const [payment] = await tx
    .insert(schema.payments)
    .values({
      bookingId: booking.id,
      amountPaise: bill.totalPaise,
      breakdown: { lines: bill.lines },
    })
    .onConflictDoNothing()
    .returning();
  if (payment) await paymentEvent(tx, payment.id, null, 'PENDING', principal);
}

async function paymentEvent(
  tx: Database,
  paymentId: string,
  from: PaymentStatus | null,
  to: PaymentStatus,
  principal: Principal,
  reason?: string,
  payload?: object,
) {
  await tx.insert(schema.paymentEvents).values({
    paymentId,
    fromStatus: from,
    toStatus: to,
    ...actorOf(principal),
    reason: reason ?? null,
    payload: payload ?? null,
  });
}

async function currentPayment(db: Database, bookingId: string): Promise<PaymentRow> {
  const [p] = await db
    .select()
    .from(schema.payments)
    .where(eq(schema.payments.bookingId, bookingId))
    .orderBy(desc(schema.payments.createdAt))
    .limit(1);
  if (!p) throw new AppError('NOT_FOUND', 'No payment for this booking yet');
  return p;
}

/** Conditional status update + event, so concurrent actions can't both win. */
async function move(
  tx: Database,
  p: PaymentRow,
  event: PaymentEvent,
  actor: Parameters<typeof paymentMachine.next>[2],
  principal: Principal,
  set: Partial<typeof schema.payments.$inferInsert> = {},
  reason?: string,
): Promise<PaymentRow> {
  const to = paymentMachine.next(p.status, event, actor);
  const [row] = await tx
    .update(schema.payments)
    .set({ status: to, ...set })
    .where(and(eq(schema.payments.id, p.id), eq(schema.payments.status, p.status)))
    .returning();
  if (!row)
    throw new AppError('STATE_CONFLICT', 'The payment changed meanwhile; refresh and try again');
  await paymentEvent(tx, p.id, p.status, to, principal, reason);
  return row;
}

/** CONFIRMED → SETTLED: posts commission (if any) to the mechanic ledger and closes the booking. */
async function settle(
  deps: Pick<BookingDeps, 'jobs' | 'customerAppUrl'>,
  tx: Database,
  p: PaymentRow,
  booking: BookingRow,
  request: RequestRow,
): Promise<PaymentRow> {
  const [rule] = await tx
    .select()
    .from(schema.pricingRules)
    .where(eq(schema.pricingRules.id, request.pricingRuleId));
  const commission = commissionOn(p.amountPaise, rule?.commissionBps ?? 0);
  if (commission > 0) {
    await tx
      .insert(schema.mechanicLedgerEntries)
      .values({
        mechanicId: booking.mechanicId,
        bookingId: booking.id,
        paymentId: p.id,
        kind: 'COMMISSION_DUE',
        amountPaise: commission,
        memo: 'Platform commission',
      })
      .onConflictDoNothing();
  }
  const settled = await move(tx, p, 'SETTLE', 'SYSTEM', SYSTEM, { settledAt: new Date() });
  const [closed] = await tx
    .update(schema.bookings)
    .set({ status: 'CLOSED', closedAt: sql`now()` })
    .where(and(eq(schema.bookings.id, booking.id), eq(schema.bookings.status, 'COMPLETED')))
    .returning();
  if (closed)
    await recordBookingEvent(tx, {
      bookingId: booking.id,
      from: 'COMPLETED',
      to: 'CLOSED',
      principal: SYSTEM,
      reason: 'payment settled',
    });
  const lines = (p.breakdown as { lines: Array<{ code: string; amountPaise: number }> }).lines;
  await emailCustomer(deps, tx, {
    customerUserId: request.customerUserId,
    requestId: request.id,
    bookingId: booking.id,
    template: 'booking.receipt',
    dedupeKey: `email:receipt:${p.id}`,
    data: {
      amount: formatInr(p.amountPaise, 'en'),
      lines: [
        ...lines.map((l): [string, string] => [
          l.code.replaceAll('_', ' ').toLowerCase(),
          formatInr(l.amountPaise, 'en'),
        ]),
        ['Total', formatInr(p.amountPaise, 'en')],
      ],
    },
  });
  return settled;
}

function notify(
  deps: BookingDeps,
  bookingId: string,
  mechanicUserId: string,
  customerUserId: string | null,
) {
  const payload = { bookingId, status: 'PAYMENT' };
  deps.publisher.toRoom(rooms.booking(bookingId), 'booking:status', payload);
  deps.publisher.toRoom(rooms.user(mechanicUserId), 'booking:status', payload);
  if (customerUserId) deps.publisher.toRoom(rooms.user(customerUserId), 'booking:status', payload);
}

/** The mechanic records cash/UPI received. A different amount from the bill goes straight to dispute. */
export async function recordPayment(
  deps: BookingDeps,
  principal: Extract<Principal, { kind: 'user' }>,
  bookingId: string,
  input: { method: 'CASH' | 'UPI'; amountPaise: number; upiReference?: string | null | undefined },
) {
  const l = await loadBookingFor(deps.db, principal, bookingId);
  if (l.relation !== 'MECHANIC' || !can(principal, 'payment:record'))
    throw new AppError('FORBIDDEN', 'Only the assigned mechanic records payment');
  const p = await currentPayment(deps.db, bookingId);
  await deps.db.transaction(async (tx) => {
    const set = {
      method: input.method,
      recordedAmountPaise: input.amountPaise,
      upiReference: input.upiReference ?? null,
      recordedAt: new Date(),
    };
    if (input.amountPaise === p.amountPaise) {
      const row = await move(tx, p, 'RECORD', 'MECHANIC', principal, set);
      await deps.jobs.enqueue(
        'payment.autoconfirm',
        { paymentId: row.id },
        { tx, startAfterSeconds: AUTO_CONFIRM_AFTER_S, singletonKey: `autoconfirm:${row.id}` },
      );
      await enqueuePush(deps.jobs, tx, {
        target: l.request.customerUserId
          ? { userId: l.request.customerUserId }
          : { guestContactId: l.request.guestContactId! },
        kind: 'PAYMENT_RECORDED',
        url: `/request/${l.request.id}`,
        dedupeKey: `paid:${row.id}`,
      });
    } else {
      await move(
        tx,
        p,
        'DISPUTE',
        'MECHANIC',
        principal,
        set,
        `recorded ${input.amountPaise} vs billed ${p.amountPaise}`,
      );
      await disputeBooking(tx, l.booking, principal, 'Payment amount differs from the bill');
    }
  });
  notify(deps, bookingId, l.mechanicUserId, l.request.customerUserId);
}

async function disputeBooking(
  tx: Database,
  booking: BookingRow,
  principal: Principal,
  description: string,
) {
  const [row] = await tx
    .update(schema.bookings)
    .set({ status: 'DISPUTED' })
    .where(and(eq(schema.bookings.id, booking.id), eq(schema.bookings.status, 'COMPLETED')))
    .returning();
  if (row)
    await recordBookingEvent(tx, {
      bookingId: booking.id,
      from: 'COMPLETED',
      to: 'DISPUTED',
      principal,
      reason: description,
    });
  await tx.insert(schema.complaints).values({
    bookingId: booking.id,
    ...(principal.kind === 'guest'
      ? { raisedByGuestId: principal.guestContactId }
      : { raisedByUserId: principal.kind === 'user' ? principal.userId : null }),
    category: 'PAYMENT',
    description,
  });
}

function customerActor(principal: Principal) {
  return principal.kind === 'guest' ? ('GUEST' as const) : ('CUSTOMER' as const);
}

export async function confirmPayment(deps: BookingDeps, principal: Principal, bookingId: string) {
  const l = await loadBookingFor(deps.db, principal, bookingId);
  if (
    l.relation !== 'CUSTOMER' ||
    !can(principal, 'payment:confirm', {
      participantUserIds: l.request.customerUserId ? [l.request.customerUserId] : [],
      serviceRequestId: l.request.id,
    })
  ) {
    throw new AppError('FORBIDDEN', 'Only the customer confirms payment');
  }
  const p = await currentPayment(deps.db, bookingId);
  await deps.db.transaction(async (tx) => {
    const confirmed = await move(tx, p, 'CONFIRM', customerActor(principal), principal, {
      confirmedAt: new Date(),
    });
    await settle(deps, tx, confirmed, l.booking, l.request);
  });
  notify(deps, bookingId, l.mechanicUserId, l.request.customerUserId);
}

export async function disputePayment(
  deps: BookingDeps,
  principal: Principal,
  bookingId: string,
  reason: string,
) {
  const l = await loadBookingFor(deps.db, principal, bookingId);
  if (
    l.relation !== 'CUSTOMER' ||
    !can(principal, 'payment:dispute', {
      participantUserIds: l.request.customerUserId ? [l.request.customerUserId] : [],
      serviceRequestId: l.request.id,
    })
  ) {
    throw new AppError('FORBIDDEN', 'Only the customer can dispute payment here');
  }
  const p = await currentPayment(deps.db, bookingId);
  await deps.db.transaction(async (tx) => {
    await move(tx, p, 'DISPUTE', customerActor(principal), principal, {}, reason);
    await disputeBooking(tx, l.booking, principal, reason);
  });
  notify(deps, bookingId, l.mechanicUserId, l.request.customerUserId);
  deps.publisher.toRoom(rooms.admin, 'admin:alert', { kind: 'PAYMENT_DISPUTED', bookingId });
}

/** After 24 h of customer silence the payment is confirmed automatically (decision §15.3). */
export async function autoConfirmPayment(
  deps: Pick<BookingDeps, 'db' | 'jobs' | 'customerAppUrl'>,
  paymentId: string,
): Promise<boolean> {
  return deps.db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.id, paymentId))
      .for('update');
    if (!p || p.status !== 'RECORDED_BY_MECHANIC') return false;
    const [row] = await tx
      .select({ booking: schema.bookings, request: schema.serviceRequests })
      .from(schema.bookings)
      .innerJoin(
        schema.serviceRequests,
        eq(schema.serviceRequests.id, schema.bookings.serviceRequestId),
      )
      .where(eq(schema.bookings.id, p.bookingId));
    const confirmed = await move(
      tx,
      p,
      'CONFIRM',
      'SYSTEM',
      SYSTEM,
      { confirmedAt: new Date(), autoConfirmed: true },
      'auto-confirmed after 24 h',
    );
    await settle(deps, tx, confirmed, row!.booking, row!.request);
    return true;
  });
}

/** Admin closes a dispute: settle (optionally correcting the amount) or send back for re-recording. */
export async function resolvePaymentDispute(
  deps: BookingDeps,
  admin: Extract<Principal, { kind: 'user' }>,
  bookingId: string,
  input: { action: 'SETTLE' | 'RESET'; amountPaise?: number | undefined; note: string },
  meta: RequestMeta,
) {
  const p = await currentPayment(deps.db, bookingId);
  await deps.db.transaction(async (tx) => {
    if (input.action === 'RESET') {
      await move(
        tx,
        p,
        'RESET',
        'ADMIN',
        admin,
        { method: null, recordedAmountPaise: null, recordedAt: null },
        input.note,
      );
    } else {
      await move(
        tx,
        p,
        'RESOLVE',
        'ADMIN',
        admin,
        {
          settledAt: new Date(),
          ...(input.amountPaise !== undefined ? { amountPaise: input.amountPaise } : {}),
        },
        input.note,
      );
      const [closed] = await tx
        .update(schema.bookings)
        .set({ status: 'CLOSED', closedAt: sql`now()` })
        .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.status, 'DISPUTED')))
        .returning();
      if (closed)
        await recordBookingEvent(tx, {
          bookingId,
          from: 'DISPUTED',
          to: 'CLOSED',
          principal: admin,
          reason: input.note,
        });
    }
    await recordAudit(
      tx,
      admin,
      {
        action: `payment.dispute_${input.action.toLowerCase()}`,
        entityType: 'payment',
        entityId: p.id,
        before: { status: p.status, amountPaise: p.amountPaise },
        after: input,
      },
      meta,
    );
  });
}
