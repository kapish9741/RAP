import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { ApiError, Overview, RequestView } from '@roadside/contracts';
import { eq, schema } from '@roadside/database';

import { createAdmin } from '../identity/create-admin.js';
import {
  approvedMechanic,
  asApp,
  bearer,
  guestRequest,
  idem,
  startHarness,
  testOrigins,
  waitFor,
  type Harness,
} from '../../test/harness.js';

let h: Harness;
let cookie: string;
beforeAll(async () => {
  h = await startHarness();
  await createAdmin(h.ctx.db.db, {
    email: 'ops-admin@example.com',
    name: 'Ops',
    password: 'a-long-admin-password',
  });
  const signIn = await h.app.inject({
    method: 'POST',
    url: '/v1/auth/sign-in/email',
    payload: { email: 'ops-admin@example.com', password: 'a-long-admin-password' },
  });
  cookie = (signIn.headers['set-cookie'] as string[]).map((c) => c.split(';')[0]).join('; ');
});
afterAll(async () => {
  await h.close();
});

const admin = (method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>) =>
  h.app.inject({
    method,
    url,
    headers: { ...asApp(cookie, testOrigins.admin), ...idem() },
    ...(payload ? { payload } : {}),
  });

async function noMechanicRequest() {
  const created = (await guestRequest(h)).json<{ request: RequestView; guestToken: string }>();
  await waitFor(
    async () => {
      const v = (
        await h.app.inject({
          method: 'GET',
          url: `/v1/service-requests/${created.request.id}`,
          headers: bearer(created.guestToken),
        })
      ).json<RequestView>();
      return v.status === 'NO_MECHANIC_FOUND';
    },
    15_000,
    'NO_MECHANIC_FOUND',
  );
  return created;
}

describe('admin operations', () => {
  it('assigns a mechanic by hand after no one was found, with a full audited timeline', async () => {
    const created = await noMechanicRequest();
    const needing = (await admin('GET', '/v1/admin/requests')).json<Array<{ id: string }>>();
    expect(needing.map((r) => r.id)).toContain(created.request.id);

    const m = await approvedMechanic(h, 'Phoned');
    const eligible = (await admin('GET', `/v1/admin/requests/${created.request.id}/eligible`)).json<
      Array<{ mechanicId: string }>
    >();
    expect(eligible.map((e) => e.mechanicId)).toContain(m.mechanicId);

    const assigned = await admin('POST', `/v1/admin/requests/${created.request.id}/assign`, {
      mechanicId: m.mechanicId,
      reason: 'Called Raju, he is nearby',
    });
    expect(assigned.statusCode).toBe(200);
    const bookingId = assigned.json<{ bookingId: string }>().bookingId;
    const view = (
      await h.app.inject({
        method: 'GET',
        url: `/v1/service-requests/${created.request.id}`,
        headers: bearer(created.guestToken),
      })
    ).json<RequestView>();
    expect(view).toMatchObject({ status: 'ASSIGNED', isActive: true });

    // The same mechanic can't be assigned a second job.
    const other = await noMechanicRequest();
    expect(
      (
        await admin('POST', `/v1/admin/requests/${other.request.id}/assign`, {
          mechanicId: m.mechanicId,
          reason: 'try',
        })
      ).json<ApiError>().error.code,
    ).toBe('MECHANIC_BUSY');

    const timeline = (await admin('GET', `/v1/admin/bookings/${bookingId}/timeline`)).json<
      Array<{ scope: string; status: string }>
    >();
    expect(timeline.map((e) => `${e.scope}:${e.status}`)).toEqual(
      expect.arrayContaining(['REQUEST:NO_MECHANIC_FOUND', 'REQUEST:ASSIGNED', 'BOOKING:ASSIGNED']),
    );
    const audit = (await admin('GET', `/v1/admin/audit-logs?entityId=${bookingId}`)).json<{
      items: Array<{ action: string }>;
    }>();
    expect(audit.items.map((a) => a.action)).toEqual(
      expect.arrayContaining(['booking.manual_assign', 'admin.booking.viewed']),
    );
  });

  it('cancels a booking and re-dispatches it when asked', async () => {
    const created = await noMechanicRequest();
    const m = await approvedMechanic(h, 'Cancelled');
    const bookingId = (
      await admin('POST', `/v1/admin/requests/${created.request.id}/assign`, {
        mechanicId: m.mechanicId,
        reason: 'manual',
      })
    ).json<{ bookingId: string }>().bookingId;
    expect(
      (
        await admin('POST', `/v1/admin/bookings/${bookingId}/cancel`, {
          reason: 'Mechanic unreachable',
          redispatch: true,
        })
      ).statusCode,
    ).toBe(200);
    const [b] = await h.ctx.db.db
      .select()
      .from(schema.bookings)
      .where(eq(schema.bookings.id, bookingId));
    expect(b?.status).toBe('CANCELLED_BY_ADMIN');
    const [r] = await h.ctx.db.db
      .select()
      .from(schema.serviceRequests)
      .where(eq(schema.serviceRequests.id, created.request.id));
    expect(r).toMatchObject({ dispatchAttempt: 2 });
    expect(['SEARCHING', 'NO_MECHANIC_FOUND']).toContain(r?.status);
  });

  it('reports overview numbers and keeps admin endpoints away from non-admins', async () => {
    const ov = (await admin('GET', '/v1/admin/overview')).json<Overview>();
    expect(ov.last7Days).toHaveLength(7);
    expect(ov.now.activeBookings).toBeGreaterThanOrEqual(1);
    expect(ov.kpis.noMechanicRate).toBeGreaterThan(0);
    const m = await approvedMechanic(h, 'Nosy');
    expect(
      (
        await h.app.inject({
          method: 'GET',
          url: '/v1/admin/overview',
          headers: { cookie: m.cookie },
        })
      ).statusCode,
    ).toBe(403);
  });
});
