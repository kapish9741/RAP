import { randomInt } from 'node:crypto';

import type { Principal } from '@roadside/auth';
import type { BookingMechanicView, OfferView } from '@roadside/contracts';
import { formatPin } from '@roadside/domain';
import { and, eq, gt, inArray, ne, schema, sql, type Database } from '@roadside/database';

import { AppError } from '../../errors.js';
import { rooms } from '../../infra/publisher.js';
import { mechanicBookingView, offerView, type BookingViewDeps } from '../bookings/views.js';
import { emailCustomer } from '../notifications/customer-email.js';
import { enqueuePush } from '../push/push.js';
import { violatedConstraint } from '../requests/idempotency.js';
import { recordBookingEvent, recordRequestEvent } from '../shared/events.js';
import { triggerNextRound, type DispatchDeps } from './round.js';

export type OfferDeps = DispatchDeps & BookingViewDeps;

async function mechanicIdFor(db: Database, userId: string): Promise<string> {
  const [m] = await db
    .select({ id: schema.mechanicProfiles.id })
    .from(schema.mechanicProfiles)
    .where(eq(schema.mechanicProfiles.userId, userId));
  if (!m) throw new AppError('NOT_FOUND', 'Mechanic profile not found');
  return m.id;
}

export async function listPendingOffers(deps: OfferDeps, userId: string): Promise<OfferView[]> {
  const mechanicId = await mechanicIdFor(deps.db, userId);
  const rows = await deps.db
    .select({
      offer: schema.dispatchOffers,
      request: schema.serviceRequests,
      category: schema.serviceCategories,
    })
    .from(schema.dispatchOffers)
    .innerJoin(
      schema.serviceRequests,
      eq(schema.serviceRequests.id, schema.dispatchOffers.serviceRequestId),
    )
    .innerJoin(
      schema.serviceCategories,
      eq(schema.serviceCategories.id, schema.serviceRequests.categoryId),
    )
    .where(
      and(
        eq(schema.dispatchOffers.mechanicId, mechanicId),
        eq(schema.dispatchOffers.status, 'PENDING'),
        gt(schema.dispatchOffers.expiresAt, sql`now()`),
      ),
    );
  return rows.map((r) => offerView(r.offer, r.request, r.category));
}

/**
 * Atomic assignment (architecture §7.4). One transaction:
 *   1. request SEARCHING → ASSIGNED, conditionally: this row update serialises concurrent accepts;
 *   2. the offer must be this mechanic's, PENDING and unexpired by the database clock;
 *   3. the booking insert is protected by partial unique indexes (one active booking per
 *      request and per mechanic), so even buggy code can't double-assign;
 *   4. the other pending offers are superseded, events written, then everything commits.
 * Any failure rolls back all of it.
 */
export async function acceptOffer(
  deps: OfferDeps,
  principal: Extract<Principal, { kind: 'user' }>,
  offerId: string,
): Promise<BookingMechanicView> {
  const mechanicId = await mechanicIdFor(deps.db, principal.userId);
  const losers: Array<{ mechanicId: string; offerId: string }> = [];

  const { booking, request } = await deps.db.transaction(async (tx) => {
    const [offer] = await tx
      .select()
      .from(schema.dispatchOffers)
      .where(
        and(
          eq(schema.dispatchOffers.id, offerId),
          eq(schema.dispatchOffers.mechanicId, mechanicId),
        ),
      );
    if (!offer) throw new AppError('NOT_FOUND', 'Offer not found');

    const [request] = await tx
      .update(schema.serviceRequests)
      .set({ status: 'ASSIGNED', assignedAt: sql`now()` })
      .where(
        and(
          eq(schema.serviceRequests.id, offer.serviceRequestId),
          eq(schema.serviceRequests.status, 'SEARCHING'),
          eq(schema.serviceRequests.dispatchAttempt, offer.dispatchAttempt),
        ),
      )
      .returning();
    if (!request) throw new AppError('OFFER_UNAVAILABLE', 'This job was taken or cancelled');

    const [accepted] = await tx
      .update(schema.dispatchOffers)
      .set({ status: 'ACCEPTED', respondedAt: sql`now()` })
      .where(
        and(
          eq(schema.dispatchOffers.id, offerId),
          eq(schema.dispatchOffers.status, 'PENDING'),
          gt(schema.dispatchOffers.expiresAt, sql`now()`),
        ),
      )
      .returning();
    if (!accepted) throw new AppError('OFFER_UNAVAILABLE', 'This offer has expired');

    const [category] = await tx
      .select()
      .from(schema.serviceCategories)
      .where(eq(schema.serviceCategories.id, request.categoryId));
    let booking: typeof schema.bookings.$inferSelect;
    try {
      const [row] = await tx
        .insert(schema.bookings)
        .values({
          serviceRequestId: request.id,
          acceptedOfferId: offerId,
          mechanicId,
          customerUserId: request.customerUserId,
          guestContactId: request.guestContactId,
          kind: category!.requiresTowing ? 'TOWING' : 'ROADSIDE',
          startPin: formatPin(randomInt(0, 10_000)),
          isSimulated: request.isSimulated,
        })
        .returning();
      booking = row!;
    } catch (error) {
      if (violatedConstraint(error) === 'bookings_active_mechanic_uq') {
        throw new AppError('MECHANIC_BUSY', 'Finish your current job before accepting another');
      }
      throw error;
    }

    const superseded = await tx
      .update(schema.dispatchOffers)
      .set({ status: 'SUPERSEDED', respondedAt: sql`now()` })
      .where(
        and(
          eq(schema.dispatchOffers.serviceRequestId, request.id),
          eq(schema.dispatchOffers.status, 'PENDING'),
          ne(schema.dispatchOffers.id, offerId),
        ),
      )
      .returning({ id: schema.dispatchOffers.id, mechanicId: schema.dispatchOffers.mechanicId });
    losers.push(...superseded.map((s) => ({ mechanicId: s.mechanicId, offerId: s.id })));

    await tx
      .update(schema.mechanicProfiles)
      .set({ lastAssignedAt: sql`now()` })
      .where(eq(schema.mechanicProfiles.id, mechanicId));
    await recordRequestEvent(tx, {
      requestId: request.id,
      from: 'SEARCHING',
      to: 'ASSIGNED',
      principal,
      payload: { offerId, mechanicId },
    });
    await recordBookingEvent(tx, { bookingId: booking.id, from: null, to: 'ASSIGNED', principal });
    await enqueuePush(deps.jobs, tx, {
      target: request.customerUserId
        ? { userId: request.customerUserId }
        : { guestContactId: request.guestContactId! },
      kind: 'BOOKING_ASSIGNED',
      url: `/request/${request.id}`,
      dedupeKey: `assigned:${booking.id}`,
    });
    const [me] = await tx
      .select({ name: schema.mechanicProfiles.displayName })
      .from(schema.mechanicProfiles)
      .where(eq(schema.mechanicProfiles.id, mechanicId));
    await emailCustomer(deps, tx, {
      customerUserId: request.customerUserId,
      requestId: request.id,
      bookingId: booking.id,
      template: 'booking.assigned',
      dedupeKey: `email:assigned:${booking.id}`,
      data: { mechanicName: me?.name ?? '', service: category!.nameEn },
    });
    return { booking, request };
  });

  if (losers.length) {
    const users = await deps.db
      .select({ id: schema.mechanicProfiles.id, userId: schema.mechanicProfiles.userId })
      .from(schema.mechanicProfiles)
      .where(
        inArray(
          schema.mechanicProfiles.id,
          losers.map((l) => l.mechanicId),
        ),
      );
    for (const l of losers) {
      const userId = users.find((u) => u.id === l.mechanicId)?.userId;
      if (userId)
        deps.publisher.toRoom(rooms.user(userId), 'offer:revoked', {
          offerId: l.offerId,
          reason: 'TAKEN',
        });
    }
  }
  const assigned = { requestId: request.id, status: 'ASSIGNED', bookingId: booking.id };
  deps.publisher.toRoom(rooms.request(request.id), 'request:status', assigned);
  if (request.customerUserId)
    deps.publisher.toRoom(rooms.user(request.customerUserId), 'request:status', assigned);
  return mechanicBookingView(deps, booking, request);
}

export async function rejectOffer(
  deps: OfferDeps,
  principal: Extract<Principal, { kind: 'user' }>,
  offerId: string,
  reason: string | null,
): Promise<void> {
  const mechanicId = await mechanicIdFor(deps.db, principal.userId);
  await deps.db.transaction(async (tx) => {
    const [offer] = await tx
      .update(schema.dispatchOffers)
      .set({ status: 'REJECTED', respondedAt: sql`now()`, rejectReason: reason })
      .where(
        and(
          eq(schema.dispatchOffers.id, offerId),
          eq(schema.dispatchOffers.mechanicId, mechanicId),
          eq(schema.dispatchOffers.status, 'PENDING'),
        ),
      )
      .returning();
    if (!offer) throw new AppError('OFFER_UNAVAILABLE', 'This offer is no longer open');
    const [others] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.dispatchOffers)
      .where(
        and(
          eq(schema.dispatchOffers.serviceRequestId, offer.serviceRequestId),
          eq(schema.dispatchOffers.dispatchAttempt, offer.dispatchAttempt),
          eq(schema.dispatchOffers.status, 'PENDING'),
        ),
      );
    // Everyone in the batch said no: don't make the customer wait out the expiry.
    if ((others?.n ?? 0) === 0)
      await triggerNextRound(deps, tx, offer.serviceRequestId, offer.dispatchAttempt);
  });
}
