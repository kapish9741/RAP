import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type {
  ApiError,
  BookingCustomerView,
  BookingMechanicView,
  OfferView,
  RequestView,
} from '@roadside/contracts';
import { eq, schema, sql } from '@roadside/database';
import { createTestRequest } from '@roadside/database/testing';

import { AppError } from '../../errors.js';
import {
  asApp,
  bearer,
  guestRequest,
  idem,
  nextPhone,
  onlineMechanic,
  startHarness,
  testOrigins,
  waitFor,
  type Harness,
} from '../../test/harness.js';
import { cancelRequest } from '../requests/requests.js';
import { dispatchDeps } from './deps.js';
import { acceptOffer } from './offers.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterEach(async () => {
  // Take everyone offline so mechanics from one test never receive the next test's offers.
  await h.ctx.redis.flushdb();
  await h.ctx.db.db.execute(
    sql`UPDATE mechanic_profiles SET last_location_at = now() - interval '1 day'`,
  );
});
afterAll(async () => {
  await h.close();
});

type Created = { request: RequestView; guestToken: string };
const mech = (
  cookie: string,
  method: 'GET' | 'POST',
  url: string,
  payload?: Record<string, unknown>,
) =>
  h.app.inject({
    method,
    url,
    headers: { ...asApp(cookie, testOrigins.mechanic), ...idem() },
    ...(payload ? { payload } : {}),
  });

async function waitForOffer(cookie: string): Promise<OfferView> {
  return waitFor(
    async () => {
      const res = await h.app.inject({
        method: 'GET',
        url: '/v1/mechanic/offers',
        headers: { cookie },
      });
      return res.json<OfferView[]>()[0];
    },
    15_000,
    'offer',
  );
}

async function requestStatus(token: string, id: string) {
  return (
    await h.app.inject({ method: 'GET', url: `/v1/service-requests/${id}`, headers: bearer(token) })
  ).json<RequestView>();
}

describe('guest request creation', () => {
  it('needs an Idempotency-Key and replays the same response for the same key', async () => {
    const noKey = await h.app.inject({ method: 'POST', url: '/v1/service-requests', payload: {} });
    expect(noKey.statusCode).toBe(400);

    const phone = nextPhone();
    const first = await guestRequest(h, { phone, key: 'same-key-123' });
    expect(first.statusCode).toBe(201);
    const again = await guestRequest(h, { phone, key: 'same-key-123' });
    expect(again.statusCode).toBe(201);
    expect(again.json<Created>().request.id).toBe(first.json<Created>().request.id);
    expect(again.json<Created>().guestToken).toBe(first.json<Created>().guestToken);

    const { rows } = await h.ctx.db.pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM service_requests WHERE contact_phone_e164 = $1',
      [phone],
    );
    expect(rows[0]?.n).toBe(1);
  });

  it('rejects a reused key with a different body, a second live request, and pickups outside Sonipat', async () => {
    const phone = nextPhone();
    await guestRequest(h, { phone, key: 'reused-key-456' });
    const reused = await guestRequest(h, { phone: nextPhone(), key: 'reused-key-456' });
    expect(reused.json<ApiError>().error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const second = await guestRequest(h, { phone });
    expect(second.statusCode).toBe(409);
    expect(second.json<ApiError>().error.code).toBe('ACTIVE_REQUEST_EXISTS');

    const delhi = await h.app.inject({
      method: 'POST',
      url: '/v1/pricing/estimate',
      payload: { categoryCode: 'TYRE', vehicleType: 'BIKE', pickup: { lat: 28.6139, lng: 77.209 } },
    });
    expect(delhi.json<ApiError>().error.code).toBe('OUTSIDE_SERVICE_AREA');
  });

  it('keeps a guest token scoped to its own request', async () => {
    const a = (await guestRequest(h)).json<Created>();
    const b = (await guestRequest(h)).json<Created>();
    const peek = await h.app.inject({
      method: 'GET',
      url: `/v1/service-requests/${b.request.id}`,
      headers: bearer(a.guestToken),
    });
    expect(peek.statusCode).toBe(404);
  });
});

describe('dispatch to acceptance', () => {
  it('offers the job to a nearby mechanic with an approximate pickup, then assigns it', async () => {
    const m = await onlineMechanic(h, 'Near');
    const created = (await guestRequest(h)).json<Created>();
    const offer = await waitForOffer(m.cookie);

    // Privacy before acceptance: snapped pickup and rounded distance only.
    expect(offer.approxPickup.lat * 200).toBeCloseTo(Math.round(offer.approxPickup.lat * 200), 6);
    expect(offer.distanceM % 500).toBe(0);
    expect(offer).not.toHaveProperty('landmark');

    const accepted = await mech(m.cookie, 'POST', `/v1/offers/${offer.id}/accept`);
    expect(accepted.statusCode).toBe(200);
    const booking = accepted.json<BookingMechanicView>();
    expect(booking).toMatchObject({ status: 'ASSIGNED', landmark: 'Near the clock tower' });
    expect(booking).not.toHaveProperty('startPin');

    const view = await requestStatus(created.guestToken, created.request.id);
    expect(view.status).toBe('ASSIGNED');
    expect(view.booking?.startPin).toMatch(/^\d{4}$/);
    expect(view.booking?.mechanic.phoneE164).toBe('+919812345678');
  });

  it('runs the roadside job with PIN check, and frees the customer to ask again when done', async () => {
    const m = await onlineMechanic(h, 'Worker');
    const phone = nextPhone();
    const created = (await guestRequest(h, { phone })).json<Created>();
    const offer = await waitForOffer(m.cookie);
    const bookingId = (
      await mech(m.cookie, 'POST', `/v1/offers/${offer.id}/accept`)
    ).json<BookingMechanicView>().id;
    const pin = (await requestStatus(created.guestToken, created.request.id)).booking!.startPin!;

    expect(
      (
        await mech(m.cookie, 'POST', `/v1/bookings/${bookingId}/transitions`, {
          event: 'START_TRAVEL',
        })
      ).json<BookingMechanicView>().status,
    ).toBe('EN_ROUTE');
    expect(
      (
        await mech(m.cookie, 'POST', `/v1/bookings/${bookingId}/transitions`, { event: 'ARRIVE' })
      ).json<BookingMechanicView>().status,
    ).toBe('ARRIVED');

    const wrong = await mech(m.cookie, 'POST', `/v1/bookings/${bookingId}/pin`, {
      pin: pin === '0000' ? '1111' : '0000',
    });
    expect(wrong.json<ApiError>().error).toMatchObject({
      code: 'PIN_INCORRECT',
      fields: { pin: ['attemptsLeft:4'] },
    });
    const right = await mech(m.cookie, 'POST', `/v1/bookings/${bookingId}/pin`, { pin });
    expect(right.json<BookingMechanicView>().status).toBe('IN_SERVICE');

    const customerView = await requestStatus(created.guestToken, created.request.id);
    expect(customerView.booking?.startPin).toBeNull(); // hidden once service has started

    const done = await mech(m.cookie, 'POST', `/v1/bookings/${bookingId}/transitions`, {
      event: 'COMPLETE',
    });
    expect(done.json<BookingMechanicView>().status).toBe('COMPLETED');
    expect((await guestRequest(h, { phone })).statusCode).toBe(201); // no longer blocked
  });

  it('locks the PIN after five wrong attempts', async () => {
    const m = await onlineMechanic(h, 'Locked');
    await guestRequest(h);
    const offer = await waitForOffer(m.cookie);
    const bookingId = (
      await mech(m.cookie, 'POST', `/v1/offers/${offer.id}/accept`)
    ).json<BookingMechanicView>().id;
    await h.ctx.db.db
      .update(schema.bookings)
      .set({ status: 'ARRIVED', startPin: '4321' })
      .where(eq(schema.bookings.id, bookingId));
    const codes: string[] = [];
    for (let i = 0; i < 6; i++) {
      codes.push(
        (
          await mech(m.cookie, 'POST', `/v1/bookings/${bookingId}/pin`, { pin: '1111' })
        ).json<ApiError>().error.code,
      );
    }
    expect(codes).toEqual([
      'PIN_INCORRECT',
      'PIN_INCORRECT',
      'PIN_INCORRECT',
      'PIN_INCORRECT',
      'PIN_LOCKED',
      'PIN_LOCKED',
    ]);
    expect(
      (
        await mech(m.cookie, 'POST', `/v1/bookings/${bookingId}/pin`, { pin: '4321' })
      ).json<ApiError>().error.code,
    ).toBe('PIN_LOCKED');
  });
});

describe('re-dispatch and fallbacks', () => {
  it('re-dispatches to another mechanic when the assigned one cancels, never back to them', async () => {
    const first = await onlineMechanic(h, 'Quitter', { lat: 28.994, lng: 77.0155 });
    const created = (await guestRequest(h)).json<Created>();
    const offer = await waitForOffer(first.cookie);
    const bookingId = (
      await mech(first.cookie, 'POST', `/v1/offers/${offer.id}/accept`)
    ).json<BookingMechanicView>().id;

    const second = await onlineMechanic(h, 'Backup', { lat: 28.997, lng: 77.019 });
    const cancel = await mech(first.cookie, 'POST', `/v1/bookings/${bookingId}/cancel`, {
      reason: 'Bike broke down',
    });
    expect(cancel.statusCode).toBe(200);
    expect((await requestStatus(created.guestToken, created.request.id)).status).toBe('SEARCHING');

    const next = await waitForOffer(second.cookie);
    expect(next.id).not.toBe(offer.id);
    const firstOffers = await h.app.inject({
      method: 'GET',
      url: '/v1/mechanic/offers',
      headers: { cookie: first.cookie },
    });
    expect(firstOffers.json()).toEqual([]);
  });

  it('moves to the next mechanic straight away when the whole batch rejects', async () => {
    const m1 = await onlineMechanic(h, 'Nope', { lat: 28.994, lng: 77.0155 });
    await guestRequest(h);
    const offer = await waitForOffer(m1.cookie);
    const m2 = await onlineMechanic(h, 'Yes', { lat: 28.998, lng: 77.02 });
    expect(
      (await mech(m1.cookie, 'POST', `/v1/offers/${offer.id}/reject`, { reason: 'busy' }))
        .statusCode,
    ).toBe(200);
    const started = Date.now();
    await waitForOffer(m2.cookie);
    expect(Date.now() - started).toBeLessThan(10_000); // well before the 30 s expiry
  });

  it('reports NO_MECHANIC_FOUND when nobody is online, and searches again on retry', async () => {
    const created = (await guestRequest(h)).json<Created>();
    const exhausted = await waitFor(
      async () => {
        const v = await requestStatus(created.guestToken, created.request.id);
        return v.status === 'NO_MECHANIC_FOUND' ? v : null;
      },
      15_000,
      'NO_MECHANIC_FOUND',
    );
    expect(exhausted.isActive).toBe(false);

    const m = await onlineMechanic(h, 'Late');
    const retry = await h.app.inject({
      method: 'POST',
      url: `/v1/service-requests/${created.request.id}/retry`,
      headers: { ...bearer(created.guestToken), ...idem() },
    });
    expect(retry.json<RequestView>().status).toBe('SEARCHING');
    await waitForOffer(m.cookie);
  });

  it('lets the customer cancel while searching and withdraws the offers', async () => {
    const m = await onlineMechanic(h, 'Withdrawn');
    const created = (await guestRequest(h)).json<Created>();
    await waitForOffer(m.cookie);
    const cancel = await h.app.inject({
      method: 'POST',
      url: `/v1/service-requests/${created.request.id}/cancel`,
      headers: { ...bearer(created.guestToken), ...idem() },
      payload: { reason: 'Fixed it myself' },
    });
    expect(cancel.json<RequestView>().status).toBe('CANCELLED_BY_CUSTOMER');
    const offers = await h.app.inject({
      method: 'GET',
      url: '/v1/mechanic/offers',
      headers: { cookie: m.cookie },
    });
    expect(offers.json()).toEqual([]);
  });
});

describe('towing', () => {
  it('prices the tow by distance and runs load → transit → deliver → complete', async () => {
    const m = await onlineMechanic(
      h,
      'Tow',
      { lat: 28.995, lng: 77.017 },
      { skills: ['TOWING'], equipment: ['TOW_EQUIPMENT'] },
    );
    const res = await guestRequest(h, {
      categoryCode: 'TOWING',
      dropoff: { lat: 29.03, lng: 77.06, label: 'Sharma Motors, Murthal Road' },
    });
    expect(res.statusCode).toBe(201);
    const created = res.json<Created>();
    expect(created.request.estimate.lines.map((l) => l.code)).toContain('TOWING_DISTANCE');
    expect(created.request.estimate.distanceSource).toBe('APPROX'); // no ORS key in tests

    const offer = await waitForOffer(m.cookie);
    expect(offer.requiresTowing).toBe(true);
    const bookingId = (
      await mech(m.cookie, 'POST', `/v1/offers/${offer.id}/accept`)
    ).json<BookingMechanicView>().id;
    const pin = (await requestStatus(created.guestToken, created.request.id)).booking!.startPin!;
    for (const event of ['START_TRAVEL', 'ARRIVE'])
      await mech(m.cookie, 'POST', `/v1/bookings/${bookingId}/transitions`, { event });
    expect(
      (
        await mech(m.cookie, 'POST', `/v1/bookings/${bookingId}/pin`, { pin })
      ).json<BookingMechanicView>().status,
    ).toBe('VEHICLE_LOADED');
    for (const event of ['START_TRANSIT', 'DELIVER', 'COMPLETE']) {
      const r = await mech(m.cookie, 'POST', `/v1/bookings/${bookingId}/transitions`, { event });
      expect(r.statusCode).toBe(200);
    }
    const view = (await requestStatus(created.guestToken, created.request.id))
      .booking as BookingCustomerView;
    expect(view.status).toBe('COMPLETED');
    expect(view.timeline.map((t) => t.status)).toEqual([
      'ASSIGNED',
      'EN_ROUTE',
      'ARRIVED',
      'VEHICLE_LOADED',
      'IN_TRANSIT_TO_GARAGE',
      'DELIVERED',
      'COMPLETED',
    ]);
  });

  it('refuses a towing request without a drop-off point', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/v1/pricing/estimate',
      payload: {
        categoryCode: 'TOWING',
        vehicleType: 'CAR',
        pickup: { lat: 28.9931, lng: 77.0151 },
      },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('atomic assignment under concurrency (architecture §7.4)', () => {
  it('produces exactly one booking from 50 parallel accepts across 3 offers plus a racing cancel', async () => {
    const mechanics = await Promise.all(
      ['Race1', 'Race2', 'Race3'].map((n) => onlineMechanic(h, n)),
    );
    const { requestId, guestContactId } = await createTestRequest(h.ctx.db.db);
    await h.ctx.db.db
      .update(schema.serviceRequests)
      .set({ status: 'SEARCHING' })
      .where(eq(schema.serviceRequests.id, requestId));
    const offers = await h.ctx.db.db
      .insert(schema.dispatchOffers)
      .values(
        mechanics.map((m, i) => ({
          serviceRequestId: requestId,
          mechanicId: m.mechanicId,
          dispatchAttempt: 1,
          rank: i + 1,
          score: i,
          distanceM: 800,
          etaS: 240,
          etaSource: 'APPROX' as const,
          estEarningsPaise: 15000,
          expiresAt: new Date(Date.now() + 30_000),
        })),
      )
      .returning();

    const deps = dispatchDeps(h.ctx);
    const attempts = Array.from({ length: 50 }, (_, i) => {
      const k = i % 3;
      return acceptOffer(
        deps,
        { kind: 'user', userId: mechanics[k]!.userId, role: 'MECHANIC' },
        offers[k]!.id,
      );
    });
    const cancel = cancelRequest(
      deps,
      { kind: 'guest', guestContactId, serviceRequestId: requestId },
      requestId,
      'race',
    );
    const results = await Promise.allSettled([...attempts, cancel]);

    // Every failure is a clean, expected domain error; nothing crashed or half-committed.
    for (const r of results) {
      if (r.status === 'rejected') {
        expect(r.reason).toBeInstanceOf(AppError);
        expect(['OFFER_UNAVAILABLE', 'STATE_CONFLICT', 'MECHANIC_BUSY']).toContain(
          (r.reason as AppError).code,
        );
      }
    }

    const bookings = await h.ctx.db.db
      .select()
      .from(schema.bookings)
      .where(eq(schema.bookings.serviceRequestId, requestId));
    const finalOffers = await h.ctx.db.db
      .select()
      .from(schema.dispatchOffers)
      .where(eq(schema.dispatchOffers.serviceRequestId, requestId));
    const [request] = await h.ctx.db.db
      .select()
      .from(schema.serviceRequests)
      .where(eq(schema.serviceRequests.id, requestId));
    const acceptedCount = finalOffers.filter((o) => o.status === 'ACCEPTED').length;

    if (request!.status === 'ASSIGNED') {
      // An accept won the race: exactly one booking and one accepted offer, the rest superseded.
      expect(bookings).toHaveLength(1);
      expect(acceptedCount).toBe(1);
      expect(finalOffers.filter((o) => o.status === 'SUPERSEDED')).toHaveLength(2);
      expect(bookings[0]!.acceptedOfferId).toBe(
        finalOffers.find((o) => o.status === 'ACCEPTED')!.id,
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    } else {
      // The cancel won: no booking at all, every offer superseded.
      expect(request!.status).toBe('CANCELLED_BY_CUSTOMER');
      expect(bookings).toHaveLength(0);
      expect(acceptedCount).toBe(0);
    }
    const events = await h.ctx.db.db
      .select()
      .from(schema.serviceRequestEvents)
      .where(eq(schema.serviceRequestEvents.serviceRequestId, requestId));
    expect(events.filter((e) => e.toStatus === 'ASSIGNED').length).toBeLessThanOrEqual(1);
  });
});
