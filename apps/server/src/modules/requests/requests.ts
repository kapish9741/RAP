import type { Principal } from '@roadside/auth';
import { issueGuestToken } from '@roadside/auth';
import type { CreateRequestInput, PriceEstimate, RequestView } from '@roadside/contracts';
import { SONIPAT_SERVICE_REGION, estimatePrice, inBox, requestMachine } from '@roadside/domain';
import { and, desc, eq, inArray, schema, sql, type Database } from '@roadside/database';
import type { RoutingProvider } from '@roadside/geospatial';

import { AppError } from '../../errors.js';
import type { JobQueue } from '../../infra/jobs.js';
import { rooms, type RealtimePublisher } from '../../infra/publisher.js';
import { customerBookingView } from '../bookings/views.js';
import type { BookingViewDeps } from '../bookings/views.js';
import { resolveCategory } from '../catalog/categories.js';
import { violatedConstraint } from './idempotency.js';
import { actorOf, recordRequestEvent } from '../shared/events.js';

export interface RequestDeps extends BookingViewDeps {
  db: Database;
  routing: RoutingProvider;
  jobs: Pick<JobQueue, 'enqueue'>;
  publisher: RealtimePublisher;
}

type RequestRow = typeof schema.serviceRequests.$inferSelect;

export async function estimate(
  deps: Pick<RequestDeps, 'db' | 'routing'>,
  input: {
    categoryCode: string;
    vehicleType: 'BIKE' | 'CAR';
    pickup: { lat: number; lng: number };
    dropoff?: { lat: number; lng: number } | null | undefined;
  },
  at = new Date(),
): Promise<PriceEstimate> {
  if (!inBox(input.pickup, SONIPAT_SERVICE_REGION)) {
    throw new AppError('OUTSIDE_SERVICE_AREA', 'We only serve the Sonipat area for now');
  }
  const { category, rule } = await resolveCategory(deps.db, input.categoryCode, input.vehicleType);
  if (category.requiresTowing) {
    if (!input.dropoff)
      throw new AppError('VALIDATION', 'Choose where to tow the vehicle', {
        dropoff: ['required'],
      });
    const route = await deps.routing.route(input.pickup, input.dropoff);
    return estimatePrice(rule, {
      at,
      towingKm: route.distanceM / 1000,
      distanceSource: route.source,
    });
  }
  return estimatePrice(rule, { at });
}

/** Loads a request and checks the caller may see it (owner, the guest token's request, or admin). */
export async function loadRequestFor(
  db: Database,
  principal: Principal,
  requestId: string,
): Promise<RequestRow> {
  const [row] = await db
    .select()
    .from(schema.serviceRequests)
    .where(eq(schema.serviceRequests.id, requestId));
  if (!row) throw new AppError('NOT_FOUND', 'Request not found');
  const { can } = await import('@roadside/auth');
  const scope = {
    participantUserIds: row.customerUserId ? [row.customerUserId] : [],
    serviceRequestId: row.id,
  };
  if (!can(principal, 'request:read', scope)) throw new AppError('NOT_FOUND', 'Request not found');
  return row;
}

export async function requestView(deps: RequestDeps, row: RequestRow): Promise<RequestView> {
  const [category] = await deps.db
    .select()
    .from(schema.serviceCategories)
    .where(eq(schema.serviceCategories.id, row.categoryId));
  const [booking] = await deps.db
    .select()
    .from(schema.bookings)
    .where(eq(schema.bookings.serviceRequestId, row.id))
    .orderBy(desc(schema.bookings.createdAt))
    .limit(1);
  return {
    id: row.id,
    status: row.status,
    isActive: row.isActive,
    category: { code: category!.code, nameEn: category!.nameEn, nameHi: category!.nameHi },
    vehicleType: row.vehicleType,
    pickup: row.pickupLocation,
    landmark: row.landmark,
    dropoff: row.dropoffLocation ? { ...row.dropoffLocation, label: row.dropoffLabel ?? '' } : null,
    estimate: row.priceEstimate as PriceEstimate,
    createdAt: row.createdAt.toISOString(),
    searchStartedAt: row.searchStartedAt?.toISOString() ?? null,
    // A mechanic who cancelled is no longer shown; the search continues.
    booking:
      booking && booking.status !== 'CANCELLED_BY_MECHANIC'
        ? await customerBookingView(deps, booking, row)
        : null,
  };
}

/**
 * Creates a request for a registered customer or a guest, inside the caller's idempotency
 * transaction, and enqueues the first dispatch round in the same transaction (outbox, ADR-0002).
 */
export async function createRequest(
  deps: RequestDeps,
  tx: Database,
  caller:
    | { kind: 'user'; userId: string; name: string; phoneE164: string | null }
    | { kind: 'anonymous' },
  input: CreateRequestInput,
  priced: PriceEstimate,
): Promise<{ request: RequestRow; guestToken: string | null }> {
  if (input.acceptedTotalPaise !== priced.totalPaise) {
    throw new AppError('PRICE_CHANGED', 'The price changed; please review it again');
  }
  const { category } = await resolveCategory(tx, input.categoryCode, input.vehicleType);

  let customerUserId: string | null = null;
  let guestContactId: string | null = null;
  let contactName: string;
  let contactPhone: string;
  if (caller.kind === 'user') {
    customerUserId = caller.userId;
    contactName = input.contact?.name ?? caller.name;
    const phone = input.contact?.phoneE164 ?? caller.phoneE164;
    if (!phone)
      throw new AppError('VALIDATION', 'Add a mobile number so the mechanic can call you', {
        contact: ['phone required'],
      });
    contactPhone = phone;
    if (input.vehicleId) {
      const [own] = await tx
        .select({ id: schema.vehicles.id })
        .from(schema.vehicles)
        .where(
          and(
            eq(schema.vehicles.id, input.vehicleId),
            eq(schema.vehicles.ownerUserId, caller.userId),
          ),
        );
      if (!own) throw new AppError('VALIDATION', 'Unknown vehicle', { vehicleId: ['unknown'] });
    }
  } else {
    if (!input.contact)
      throw new AppError('VALIDATION', 'Name and mobile number are required', {
        contact: ['required'],
      });
    if (input.vehicleId)
      throw new AppError('VALIDATION', 'Guests cannot use saved vehicles', {
        vehicleId: ['not allowed'],
      });
    contactName = input.contact.name;
    contactPhone = input.contact.phoneE164;
    const [blocked] = await tx
      .select({ id: schema.guestContacts.id })
      .from(schema.guestContacts)
      .where(
        and(
          eq(schema.guestContacts.phoneE164, contactPhone),
          sql`${schema.guestContacts.blockedAt} IS NOT NULL`,
        ),
      )
      .limit(1);
    if (blocked)
      throw new AppError('FORBIDDEN', 'Requests from this number are blocked; contact support');
    const [guest] = await tx
      .insert(schema.guestContacts)
      .values({
        name: contactName,
        phoneE164: contactPhone,
        consentVersion: input.consentVersion,
        consentAt: new Date(),
      })
      .returning();
    guestContactId = guest!.id;
  }

  let request: RequestRow;
  try {
    const [row] = await tx
      .insert(schema.serviceRequests)
      .values({
        customerUserId,
        guestContactId,
        contactName,
        contactPhoneE164: contactPhone,
        vehicleType: input.vehicleType,
        vehicleId: input.vehicleId ?? null,
        categoryId: category.id,
        description: input.description ?? null,
        pickupLocation: { lat: input.pickup.lat, lng: input.pickup.lng },
        pickupAccuracyM: input.pickup.accuracyM ? Math.round(input.pickup.accuracyM) : null,
        landmark: input.landmark ?? null,
        dropoffLocation: input.dropoff ? { lat: input.dropoff.lat, lng: input.dropoff.lng } : null,
        dropoffLabel: input.dropoff?.label ?? null,
        pricingRuleId: priced.pricingRuleId,
        priceEstimate: priced,
      })
      .returning();
    request = row!;
  } catch (error) {
    if (violatedConstraint(error)?.startsWith('service_requests_active')) {
      throw new AppError('ACTIVE_REQUEST_EXISTS', 'You already have an active request');
    }
    throw error;
  }

  const principal: Principal = guestContactId
    ? { kind: 'guest', guestContactId, serviceRequestId: request.id }
    : { kind: 'user', userId: customerUserId!, role: 'CUSTOMER' };
  await recordRequestEvent(tx, { requestId: request.id, from: null, to: 'CREATED', principal });
  const guestToken = guestContactId
    ? await issueGuestToken(tx, { guestContactId, serviceRequestId: request.id })
    : null;
  await deps.jobs.enqueue(
    'dispatch.round',
    { requestId: request.id, attempt: 1, afterRound: 0 },
    { tx },
  );
  return { request, guestToken };
}

/** Customer cancels before assignment (or after no mechanic was found). Free of charge. */
export async function cancelRequest(
  deps: RequestDeps,
  principal: Principal,
  requestId: string,
  reason: string | null,
) {
  await loadRequestFor(deps.db, principal, requestId);
  const revoked: Array<{ mechanicUserId: string; offerId: string }> = [];
  await deps.db.transaction(async (tx) => {
    const [req] = await tx
      .select()
      .from(schema.serviceRequests)
      .where(eq(schema.serviceRequests.id, requestId))
      .for('update');
    const actor = actorOf(principal).actorType === 'GUEST' ? 'GUEST' : 'CUSTOMER';
    if (!requestMachine.can(req!.status, 'CANCEL', actor)) {
      throw new AppError('STATE_CONFLICT', 'This request can no longer be cancelled here');
    }
    await tx
      .update(schema.serviceRequests)
      .set({ status: 'CANCELLED_BY_CUSTOMER', isActive: false, closedAt: sql`now()` })
      .where(eq(schema.serviceRequests.id, requestId));
    const superseded = await tx
      .update(schema.dispatchOffers)
      .set({ status: 'SUPERSEDED', respondedAt: sql`now()` })
      .where(
        and(
          eq(schema.dispatchOffers.serviceRequestId, requestId),
          eq(schema.dispatchOffers.status, 'PENDING'),
        ),
      )
      .returning({ id: schema.dispatchOffers.id, mechanicId: schema.dispatchOffers.mechanicId });
    if (superseded.length) {
      const users = await tx
        .select({ id: schema.mechanicProfiles.id, userId: schema.mechanicProfiles.userId })
        .from(schema.mechanicProfiles)
        .where(
          inArray(
            schema.mechanicProfiles.id,
            superseded.map((s) => s.mechanicId),
          ),
        );
      for (const s of superseded) {
        const userId = users.find((u) => u.id === s.mechanicId)?.userId;
        if (userId) revoked.push({ mechanicUserId: userId, offerId: s.id });
      }
    }
    await tx
      .update(schema.guestAccessTokens)
      .set({ expiresAt: sql`now() + interval '24 hours'` })
      .where(eq(schema.guestAccessTokens.serviceRequestId, requestId));
    await recordRequestEvent(tx, {
      requestId,
      from: req!.status,
      to: 'CANCELLED_BY_CUSTOMER',
      principal,
      reason,
    });
  });
  for (const r of revoked)
    deps.publisher.toRoom(rooms.user(r.mechanicUserId), 'offer:revoked', {
      offerId: r.offerId,
      reason: 'CANCELLED',
    });
}

/** Search again after NO_MECHANIC_FOUND (new dispatch attempt). */
export async function retryRequest(deps: RequestDeps, principal: Principal, requestId: string) {
  await loadRequestFor(deps.db, principal, requestId);
  await deps.db.transaction(async (tx) => {
    const [req] = await tx
      .select()
      .from(schema.serviceRequests)
      .where(eq(schema.serviceRequests.id, requestId))
      .for('update');
    const actor = actorOf(principal).actorType === 'GUEST' ? 'GUEST' : 'CUSTOMER';
    if (!requestMachine.can(req!.status, 'RETRY', actor))
      throw new AppError('STATE_CONFLICT', 'Nothing to retry');
    const attempt = req!.dispatchAttempt + 1;
    try {
      await tx
        .update(schema.serviceRequests)
        .set({
          status: 'SEARCHING',
          isActive: true,
          closedAt: null,
          dispatchAttempt: attempt,
          searchStartedAt: sql`now()`,
          currentRadiusM: null,
        })
        .where(eq(schema.serviceRequests.id, requestId));
    } catch (error) {
      if (violatedConstraint(error)?.startsWith('service_requests_active')) {
        throw new AppError('ACTIVE_REQUEST_EXISTS', 'You already have another active request');
      }
      throw error;
    }
    await recordRequestEvent(tx, {
      requestId,
      from: 'NO_MECHANIC_FOUND',
      to: 'SEARCHING',
      principal,
      reason: 'retry',
    });
    await deps.jobs.enqueue('dispatch.round', { requestId, attempt, afterRound: 0 }, { tx });
  });
}

export async function activeRequestFor(
  deps: RequestDeps,
  userId: string,
): Promise<RequestView | null> {
  const [row] = await deps.db
    .select()
    .from(schema.serviceRequests)
    .where(
      and(
        eq(schema.serviceRequests.customerUserId, userId),
        eq(schema.serviceRequests.isActive, true),
      ),
    )
    .limit(1);
  return row ? requestView(deps, row) : null;
}
