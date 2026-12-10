import { can, type Principal } from '@roadside/auth';
import {
  QUOTE_TTL_S,
  bookingMachine,
  quoteMachine,
  quoteTotals,
  type QuoteItemInput,
} from '@roadside/domain';
import { and, count, eq, gt, schema, sql, type Database } from '@roadside/database';

import { AppError } from '../../errors.js';
import { rooms } from '../../infra/publisher.js';
import { loadBookingFor, type BookingDeps } from '../bookings/bookings.js';
import { enqueuePush } from '../push/push.js';
import { violatedConstraint } from '../requests/idempotency.js';
import { SYSTEM, recordBookingEvent } from '../shared/events.js';
import { emailCustomer } from '../notifications/customer-email.js';
import { formatInr } from '@roadside/i18n';
import { openPayment } from './payments.js';

function changed(deps: BookingDeps, bookingId: string, users: Array<string | null>) {
  const payload = { bookingId, status: 'QUOTE' };
  deps.publisher.toRoom(rooms.booking(bookingId), 'booking:status', payload);
  for (const u of users) if (u) deps.publisher.toRoom(rooms.user(u), 'booking:status', payload);
}

/** The mechanic quotes extra work found on site; valid for 15 minutes (architecture §4.4). */
export async function submitQuote(
  deps: BookingDeps,
  principal: Extract<Principal, { kind: 'user' }>,
  bookingId: string,
  input: { items: QuoteItemInput[]; note?: string | null | undefined },
): Promise<void> {
  const l = await loadBookingFor(deps.db, principal, bookingId);
  if (l.relation !== 'MECHANIC' || !can(principal, 'quote:submit'))
    throw new AppError('FORBIDDEN', 'Only the assigned mechanic can quote');
  if (l.booking.status !== 'IN_SERVICE')
    throw new AppError('STATE_CONFLICT', 'Quotes can be sent only while the job is in progress');
  const totals = quoteTotals(input.items);

  await deps.db.transaction(async (tx) => {
    const [n] = await tx
      .select({ n: count() })
      .from(schema.quotations)
      .where(eq(schema.quotations.bookingId, bookingId));
    let quoteId: string;
    try {
      const [q] = await tx
        .insert(schema.quotations)
        .values({
          bookingId,
          versionNo: (n?.n ?? 0) + 1,
          subtotalPaise: totals.subtotalPaise,
          totalPaise: totals.totalPaise,
          note: input.note ?? null,
          expiresAt: sql`now() + make_interval(secs => ${QUOTE_TTL_S})`,
        })
        .returning({ id: schema.quotations.id });
      quoteId = q!.id;
    } catch (error) {
      if (violatedConstraint(error) === 'quotations_one_open_uq')
        throw new AppError('STATE_CONFLICT', 'A quote is already waiting for the customer');
      throw error;
    }
    await tx.insert(schema.quotationItems).values(
      totals.lines.map((i) => ({
        quotationId: quoteId,
        kind: i.kind,
        description: i.description,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
        lineTotalPaise: i.lineTotalPaise,
      })),
    );
    await deps.jobs.enqueue(
      'quote.expire',
      { quoteId },
      { tx, startAfterSeconds: QUOTE_TTL_S + 2 },
    );
    await enqueuePush(deps.jobs, tx, {
      target: l.request.customerUserId
        ? { userId: l.request.customerUserId }
        : { guestContactId: l.request.guestContactId! },
      kind: 'QUOTE_RECEIVED',
      url: `/request/${l.request.id}`,
      dedupeKey: `quote:${quoteId}`,
    });
    await emailCustomer(deps, tx, {
      customerUserId: l.request.customerUserId,
      requestId: l.request.id,
      bookingId,
      template: 'booking.quote',
      dedupeKey: `email:quote:${quoteId}`,
      data: { amount: formatInr(totals.totalPaise, 'en') },
    });
  });
  changed(deps, bookingId, [l.mechanicUserId, l.request.customerUserId]);
}

async function loadQuote(db: Database, quoteId: string) {
  const [q] = await db.select().from(schema.quotations).where(eq(schema.quotations.id, quoteId));
  if (!q) throw new AppError('NOT_FOUND', 'Quote not found');
  return q;
}

/**
 * The customer approves or rejects. Rejecting ends the job with the visit fee (either outcome);
 * "convert to towing" additionally tells the app to start a towing request from the same place.
 */
export async function respondToQuote(
  deps: BookingDeps,
  principal: Principal,
  quoteId: string,
  input:
    | { decision: 'APPROVE' }
    | { decision: 'REJECT'; outcome: 'VISIT_FEE_ONLY' | 'CONVERT_TO_TOWING' },
): Promise<void> {
  const q = await loadQuote(deps.db, quoteId);
  const l = await loadBookingFor(deps.db, principal, q.bookingId);
  const scope = {
    participantUserIds: l.request.customerUserId ? [l.request.customerUserId] : [],
    serviceRequestId: l.request.id,
  };
  if (l.relation !== 'CUSTOMER' || !can(principal, 'quote:respond', scope))
    throw new AppError('FORBIDDEN', 'Only the customer can answer a quote');
  const actor = principal.kind === 'guest' ? 'GUEST' : 'CUSTOMER';
  const to = quoteMachine.next(
    q.status,
    input.decision === 'APPROVE' ? 'APPROVE' : 'REJECT',
    actor,
  );

  await deps.db.transaction(async (tx) => {
    const [row] = await tx
      .update(schema.quotations)
      .set({
        status: to,
        respondedAt: sql`now()`,
        rejectionOutcome: input.decision === 'REJECT' ? input.outcome : null,
      })
      .where(
        and(
          eq(schema.quotations.id, quoteId),
          eq(schema.quotations.status, 'SUBMITTED'),
          gt(schema.quotations.expiresAt, sql`now()`),
        ),
      )
      .returning();
    if (!row) throw new AppError('STATE_CONFLICT', 'This quote has expired or was withdrawn');
    if (input.decision === 'REJECT' && l.booking.status === 'IN_SERVICE') {
      const next = bookingMachine.next('IN_SERVICE', 'COMPLETE', 'SYSTEM');
      const [completed] = await tx
        .update(schema.bookings)
        .set({ status: next, billingMode: 'VISIT_FEE_ONLY', completedAt: sql`now()` })
        .where(and(eq(schema.bookings.id, l.booking.id), eq(schema.bookings.status, 'IN_SERVICE')))
        .returning();
      if (completed) {
        await recordBookingEvent(tx, {
          bookingId: completed.id,
          from: 'IN_SERVICE',
          to: next,
          principal: SYSTEM,
          reason: `quote rejected: ${input.outcome}`,
        });
        await tx
          .update(schema.serviceRequests)
          .set({ isActive: false, closedAt: sql`now()` })
          .where(eq(schema.serviceRequests.id, l.request.id));
        await openPayment(tx, completed, l.request, SYSTEM);
      }
    }
  });
  changed(deps, q.bookingId, [l.mechanicUserId, l.request.customerUserId]);
}

export async function withdrawQuote(
  deps: BookingDeps,
  principal: Extract<Principal, { kind: 'user' }>,
  quoteId: string,
): Promise<void> {
  const q = await loadQuote(deps.db, quoteId);
  const l = await loadBookingFor(deps.db, principal, q.bookingId);
  if (l.relation !== 'MECHANIC')
    throw new AppError('FORBIDDEN', 'Only the mechanic can withdraw a quote');
  const to = quoteMachine.next(q.status, 'WITHDRAW', 'MECHANIC');
  const [row] = await deps.db
    .update(schema.quotations)
    .set({ status: to, respondedAt: sql`now()` })
    .where(and(eq(schema.quotations.id, quoteId), eq(schema.quotations.status, 'SUBMITTED')))
    .returning();
  if (!row) throw new AppError('STATE_CONFLICT', 'This quote is no longer open');
  changed(deps, q.bookingId, [l.mechanicUserId, l.request.customerUserId]);
}

/** Job: an unanswered quote lapses; the mechanic can re-quote or complete with the base price. */
export async function expireQuote(db: Database, quoteId: string): Promise<boolean> {
  const [row] = await db
    .update(schema.quotations)
    .set({ status: 'EXPIRED' })
    .where(
      and(
        eq(schema.quotations.id, quoteId),
        eq(schema.quotations.status, 'SUBMITTED'),
        sql`${schema.quotations.expiresAt} <= now()`,
      ),
    )
    .returning();
  return Boolean(row);
}
