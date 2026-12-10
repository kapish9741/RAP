import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type {
  ApiError,
  BookingCustomerView,
  BookingMechanicView,
  ComplaintView,
  LedgerView,
  OfferView,
  PricingRuleView,
  RequestView,
} from '@roadside/contracts';
import { eq, schema, sql } from '@roadside/database';

import { createAdmin } from '../identity/create-admin.js';
import {
  asApp,
  bearer,
  guestRequest,
  idem,
  onlineMechanic,
  startHarness,
  testOrigins,
  waitFor,
  type Harness,
} from '../../test/harness.js';
import { dispatchDeps } from '../dispatch/deps.js';
import { autoConfirmPayment } from './payments.js';

let h: Harness;
let adminCookie: string;

beforeAll(async () => {
  h = await startHarness();
  await createAdmin(h.ctx.db.db, {
    email: 'money-admin@example.com',
    name: 'Ops',
    password: 'a-long-admin-password',
  });
  const signIn = await h.app.inject({
    method: 'POST',
    url: '/v1/auth/sign-in/email',
    payload: { email: 'money-admin@example.com', password: 'a-long-admin-password' },
  });
  adminCookie = (signIn.headers['set-cookie'] as string[]).map((c) => c.split(';')[0]).join('; ');
});
afterEach(async () => {
  await h.ctx.redis.flushdb();
  await h.ctx.db.db.execute(
    sql`UPDATE mechanic_profiles SET last_location_at = now() - interval '1 day'`,
  );
});
afterAll(async () => {
  await h.close();
});

type Created = { request: RequestView; guestToken: string };
const mech = (cookie: string, url: string, payload: Record<string, unknown> = {}) =>
  h.app.inject({
    method: 'POST',
    url,
    headers: { ...asApp(cookie, testOrigins.mechanic), ...idem() },
    payload,
  });
const guest = (token: string, url: string, payload: Record<string, unknown> = {}) =>
  h.app.inject({ method: 'POST', url, headers: { ...bearer(token), ...idem() }, payload });
const admin = (method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>) =>
  h.app.inject({
    method,
    url,
    headers: { ...asApp(adminCookie, testOrigins.admin), ...idem() },
    ...(payload ? { payload } : {}),
  });

async function view(c: Created): Promise<BookingCustomerView> {
  const res = await h.app.inject({
    method: 'GET',
    url: `/v1/service-requests/${c.request.id}`,
    headers: bearer(c.guestToken),
  });
  return res.json<RequestView>().booking!;
}

/** A booking that has reached IN_SERVICE (PIN verified). */
async function inService(name: string) {
  const m = await onlineMechanic(h, name);
  const created = (await guestRequest(h)).json<Created>();
  const offer = await waitFor(
    async () =>
      (
        await h.app.inject({
          method: 'GET',
          url: '/v1/mechanic/offers',
          headers: { cookie: m.cookie },
        })
      ).json<OfferView[]>()[0],
    15_000,
    'offer',
  );
  const bookingId = (
    await mech(m.cookie, `/v1/offers/${offer.id}/accept`)
  ).json<BookingMechanicView>().id;
  await mech(m.cookie, `/v1/bookings/${bookingId}/transitions`, { event: 'START_TRAVEL' });
  await mech(m.cookie, `/v1/bookings/${bookingId}/transitions`, { event: 'ARRIVE' });
  const pin = (await view(created)).startPin!;
  await h.app.inject({
    method: 'POST',
    url: `/v1/bookings/${bookingId}/pin`,
    headers: asApp(m.cookie, testOrigins.mechanic),
    payload: { pin },
  });
  return { m, created, bookingId };
}

const battery = {
  items: [
    { kind: 'PART', description: 'Battery 35Ah', quantity: 1, unitPricePaise: 450000 },
    { kind: 'LABOUR', description: 'Fitting', quantity: 1, unitPricePaise: 20000 },
  ],
};

describe('quote approved → pay → confirm → settle → review', () => {
  it('bills estimate + approved quote, settles on customer confirmation and updates the rating', async () => {
    const { m, created, bookingId } = await inService('Quoter');
    expect((await mech(m.cookie, `/v1/bookings/${bookingId}/quotes`, battery)).statusCode).toBe(
      200,
    );
    expect(
      (await mech(m.cookie, `/v1/bookings/${bookingId}/quotes`, battery)).json<ApiError>().error
        .code,
    ).toBe('STATE_CONFLICT');

    // Completion is blocked while the customer hasn't answered.
    expect(
      (await mech(m.cookie, `/v1/bookings/${bookingId}/transitions`, { event: 'COMPLETE' }))
        .statusCode,
    ).toBe(409);

    const quote = (await view(created)).quotes[0]!;
    expect(quote).toMatchObject({ status: 'SUBMITTED', totalPaise: 470000 });
    expect(
      (await guest(created.guestToken, `/v1/quotes/${quote.id}/respond`, { decision: 'APPROVE' }))
        .statusCode,
    ).toBe(200);

    expect(
      (await mech(m.cookie, `/v1/bookings/${bookingId}/transitions`, { event: 'COMPLETE' }))
        .statusCode,
    ).toBe(200);
    const payment = (await view(created)).payment!;
    expect(payment).toMatchObject({
      status: 'PENDING',
      amountPaise: created.request.estimate.totalPaise + 470000,
    });
    expect(payment.lines.map((l) => l.code)).toContain('QUOTE');

    expect(
      (
        await mech(m.cookie, `/v1/bookings/${bookingId}/payment/record`, {
          method: 'UPI',
          amountPaise: payment.amountPaise,
          upiReference: 'UPI123',
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await guest(created.guestToken, `/v1/bookings/${bookingId}/payment/confirm`)).statusCode,
    ).toBe(200);
    const done = await view(created);
    expect(done.status).toBe('CLOSED');
    expect(done.payment?.status).toBe('SETTLED');

    const ledger = await h.app.inject({
      method: 'GET',
      url: '/v1/mechanic/ledger',
      headers: { cookie: m.cookie },
    });
    expect(ledger.json<LedgerView>()).toMatchObject({
      balancePaise: 0,
      earnings: { jobs: 1, totalPaise: payment.amountPaise },
    });

    expect(
      (
        await guest(created.guestToken, `/v1/bookings/${bookingId}/review`, {
          rating: 5,
          comment: 'Quick and polite',
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (await guest(created.guestToken, `/v1/bookings/${bookingId}/review`, { rating: 1 }))
        .statusCode,
    ).toBe(409);
    const [profile] = await h.ctx.db.db
      .select()
      .from(schema.mechanicProfiles)
      .where(eq(schema.mechanicProfiles.id, m.mechanicId));
    expect(profile).toMatchObject({ ratingAvg: '5.00', ratingCount: 1 });
  });
});

describe('quote rejected', () => {
  it('ends the job and bills only the visit fee', async () => {
    const { m, created, bookingId } = await inService('Rejected');
    await mech(m.cookie, `/v1/bookings/${bookingId}/quotes`, battery);
    const quote = (await view(created)).quotes[0]!;
    await guest(created.guestToken, `/v1/quotes/${quote.id}/respond`, {
      decision: 'REJECT',
      outcome: 'VISIT_FEE_ONLY',
    });
    const after = await view(created);
    expect(after.status).toBe('COMPLETED');
    expect(after.payment).toMatchObject({
      amountPaise: created.request.estimate.visitFeePaise,
      lines: [{ code: 'VISIT_FEE' }],
    });
  });
});

describe('payment disputes and auto-confirm', () => {
  it('sends a mismatched amount to dispute, with a complaint, and lets admin settle it', async () => {
    const { m, created, bookingId } = await inService('Mismatch');
    await mech(m.cookie, `/v1/bookings/${bookingId}/transitions`, { event: 'COMPLETE' });
    const billed = (await view(created)).payment!.amountPaise;
    await mech(m.cookie, `/v1/bookings/${bookingId}/payment/record`, {
      method: 'CASH',
      amountPaise: billed + 5000,
    });
    const disputed = await view(created);
    expect(disputed.status).toBe('DISPUTED');
    expect(disputed.payment?.status).toBe('DISPUTED');

    const complaints = (await admin('GET', '/v1/admin/complaints?status=OPEN')).json<
      ComplaintView[]
    >();
    expect(complaints.some((c) => c.bookingId === bookingId && c.category === 'PAYMENT')).toBe(
      true,
    );

    expect(
      (
        await admin('POST', `/v1/admin/bookings/${bookingId}/payment/resolve`, {
          action: 'SETTLE',
          amountPaise: billed,
          note: 'Customer paid the bill amount',
        })
      ).statusCode,
    ).toBe(200);
    expect((await view(created)).status).toBe('CLOSED');
  });

  it('auto-confirms a recorded payment the customer never answers', async () => {
    const { m, created, bookingId } = await inService('Silent');
    await mech(m.cookie, `/v1/bookings/${bookingId}/transitions`, { event: 'COMPLETE' });
    const p = (await view(created)).payment!;
    await mech(m.cookie, `/v1/bookings/${bookingId}/payment/record`, {
      method: 'CASH',
      amountPaise: p.amountPaise,
    });
    expect(await autoConfirmPayment(dispatchDeps(h.ctx), p.id)).toBe(true);
    expect(await autoConfirmPayment(dispatchDeps(h.ctx), p.id)).toBe(false); // idempotent
    expect((await view(created)).payment).toMatchObject({ status: 'SETTLED', autoConfirmed: true });
  });
});

describe('pricing, commission and the ledger', () => {
  it('versions price changes (audited) and posts commission on settlement', async () => {
    const rules = (await admin('GET', '/v1/admin/pricing')).json<PricingRuleView[]>();
    const tyreBike = rules.find((r) => r.categoryCode === 'TYRE' && r.vehicleType === 'BIKE')!;
    const {
      id: _id,
      categoryCode: _c,
      categoryNameEn: _n,
      vehicleType: _v,
      effectiveFrom: _e,
      ...fields
    } = tyreBike;
    expect(
      (
        await admin('POST', `/v1/admin/pricing/${tyreBike.id}`, {
          ...fields,
          baseFeePaise: 20000,
          commissionBps: 1000,
        })
      ).statusCode,
    ).toBe(200);
    const live = (await admin('GET', '/v1/admin/pricing'))
      .json<PricingRuleView[]>()
      .find((r) => r.categoryCode === 'TYRE' && r.vehicleType === 'BIKE')!;
    expect(live).toMatchObject({ baseFeePaise: 20000, commissionBps: 1000 });
    expect(live.id).not.toBe(tyreBike.id);

    const { m, created, bookingId } = await inService('Commission');
    await mech(m.cookie, `/v1/bookings/${bookingId}/transitions`, { event: 'COMPLETE' });
    const p = (await view(created)).payment!;
    await mech(m.cookie, `/v1/bookings/${bookingId}/payment/record`, {
      method: 'CASH',
      amountPaise: p.amountPaise,
    });
    await guest(created.guestToken, `/v1/bookings/${bookingId}/payment/confirm`);
    const ledger = (
      await h.app.inject({
        method: 'GET',
        url: '/v1/mechanic/ledger',
        headers: { cookie: m.cookie },
      })
    ).json<LedgerView>();
    expect(ledger.balancePaise).toBe(Math.round(p.amountPaise / 10));

    await admin('POST', `/v1/admin/mechanics/${m.mechanicId}/ledger`, {
      kind: 'SETTLEMENT',
      amountPaise: -ledger.balancePaise,
      memo: 'Paid by UPI',
    });
    const after = (
      await admin('GET', `/v1/admin/mechanics/${m.mechanicId}/ledger`)
    ).json<LedgerView>();
    expect(after.balancePaise).toBe(0);

    const audit = await admin('GET', '/v1/admin/audit-logs?entityType=pricing_rule');
    expect(audit.json<{ items: Array<{ action: string }> }>().items[0]?.action).toBe(
      'pricing.changed',
    );
  });
});

describe('complaints', () => {
  it('lets a guest complain about their booking and admin resolve it', async () => {
    const { created, bookingId } = await inService('Complained');
    const res = await guest(created.guestToken, `/v1/bookings/${bookingId}/complaints`, {
      category: 'BEHAVIOUR',
      description: 'Mechanic was rude on arrival.',
    });
    expect(res.statusCode).toBe(201);
    const complaint = res.json<ComplaintView>();
    expect(complaint.raisedBy).toBe('GUEST');
    expect(
      (
        await admin('POST', `/v1/admin/complaints/${complaint.id}`, {
          status: 'RESOLVED',
          resolution: 'Spoke to the mechanic; warning issued.',
        })
      ).statusCode,
    ).toBe(200);
  });
});
