import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type {
  AdminMechanicDetail,
  AuditLogEntry,
  MechanicProfile,
  Vehicle,
} from '@roadside/contracts';
import { newId, seedReferenceData } from '@roadside/database';

import { createAdmin } from '../modules/identity/create-admin.js';
import {
  asApp,
  multipartFile,
  samplePdf,
  samplePng,
  startHarness,
  testOrigins,
  verifiedSession,
  type Harness,
} from '../test/harness.js';

let h: Harness;
let adminCookie: string;

beforeAll(async () => {
  h = await startHarness();
  await seedReferenceData(h.ctx.db.db);
  const email = `admin-${newId()}@example.com`;
  await createAdmin(h.ctx.db.db, { email, name: 'Ops', password: 'a-long-admin-password' });
  const signIn = await h.app.inject({
    method: 'POST',
    url: '/v1/auth/sign-in/email',
    payload: { email, password: 'a-long-admin-password' },
  });
  adminCookie = (signIn.headers['set-cookie'] as string[]).map((c) => c.split(';')[0]).join('; ');
});

afterAll(async () => {
  await h.close();
});

const unique = (prefix: string) => `${prefix}-${newId()}@example.com`;

describe('customer profile and vehicles', () => {
  it('records consent and manages vehicles with normalised registration numbers', async () => {
    const cookie = await verifiedSession(h, unique('cust'));
    const profile = await h.app.inject({
      method: 'PATCH',
      url: '/v1/customer/profile',
      headers: asApp(cookie),
      payload: {
        phoneE164: '+919812345678',
        preferredLocale: 'hi',
        acceptConsentVersion: '2026-12',
      },
    });
    expect(profile.json()).toMatchObject({
      phoneE164: '+919812345678',
      preferredLocale: 'hi',
      consentVersion: '2026-12',
    });

    const created = await h.app.inject({
      method: 'POST',
      url: '/v1/customer/vehicles',
      headers: asApp(cookie),
      payload: { vehicleType: 'BIKE', make: 'Hero', model: 'Splendor', regNumber: 'hr 10 ab 1234' },
    });
    expect(created.statusCode).toBe(201);
    const vehicle = created.json<Vehicle>();
    expect(vehicle.regNumber).toBe('HR10AB1234');

    const removed = await h.app.inject({
      method: 'DELETE',
      url: `/v1/customer/vehicles/${vehicle.id}`,
      headers: asApp(cookie),
    });
    expect(removed.statusCode).toBe(204);
    const list = await h.app.inject({
      method: 'GET',
      url: '/v1/customer/vehicles',
      headers: { cookie },
    });
    expect(list.json()).toEqual([]);
  });

  it("never lets one customer touch another customer's vehicle", async () => {
    const owner = await verifiedSession(h, unique('owner'));
    const other = await verifiedSession(h, unique('other'));
    const created = await h.app.inject({
      method: 'POST',
      url: '/v1/customer/vehicles',
      headers: asApp(owner),
      payload: { vehicleType: 'CAR', make: 'Maruti', model: 'Swift' },
    });
    const id = created.json<Vehicle>().id;
    const attempt = await h.app.inject({
      method: 'PUT',
      url: `/v1/customer/vehicles/${id}`,
      headers: asApp(other),
      payload: { vehicleType: 'CAR', make: 'Hacked', model: 'X' },
    });
    expect(attempt.statusCode).toBe(404);
  });
});

describe('mechanic onboarding through admin approval', () => {
  it('runs the full journey with audit records and private documents', async () => {
    const cookie = await verifiedSession(h, unique('mech'), 'Raju');
    const app = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
      h.app.inject({
        method,
        url,
        headers: asApp(cookie, testOrigins.mechanic),
        ...(payload ? { payload } : {}),
      });

    const started = await app('POST', '/v1/mechanic/onboarding');
    expect(started.statusCode).toBe(200);
    expect(started.json<MechanicProfile>().verificationStatus).toBe('DRAFT');
    const me = await h.app.inject({ method: 'GET', url: '/v1/me', headers: { cookie } });
    expect(me.json<{ role: string }>().role).toBe('MECHANIC');

    const identity = await app('PUT', '/v1/mechanic/profile/identity', {
      displayName: 'Raju Auto Works',
      phoneE164: '+919876543210',
      aadhaarLast4: '4321',
    });
    expect(identity.json<MechanicProfile>().aadhaarMasked).toBe('XXXX-XXXX-4321');

    const badCaps = await app('PUT', '/v1/mechanic/profile/capabilities', {
      skills: ['NOT_A_SKILL'],
      equipment: [],
      vehicleTypes: ['BIKE'],
    });
    expect(badCaps.statusCode).toBe(400);
    await app('PUT', '/v1/mechanic/profile/capabilities', {
      skills: ['TYRE_REPAIR', 'BATTERY'],
      equipment: ['PUNCTURE_KIT', 'JUMP_STARTER'],
      vehicleTypes: ['BIKE', 'CAR'],
    });
    await app('PUT', '/v1/mechanic/profile/operational', {
      baseLocation: { lat: 28.9931, lng: 77.0151 },
      serviceRadiusM: 8000,
    });
    await app('PUT', '/v1/mechanic/profile/availability', {
      slots: [{ dayOfWeek: 1, start: '09:00', end: '19:00' }],
    });

    const incomplete = await app('POST', '/v1/mechanic/submit');
    expect(incomplete.statusCode).toBe(400);

    const upload = (kind: string, bytes: Uint8Array, name: string, type: string) => {
      const body = multipartFile(bytes, name, type);
      return h.app.inject({
        method: 'POST',
        url: `/v1/mechanic/documents?kind=${kind}`,
        headers: { ...asApp(cookie, testOrigins.mechanic), ...body.headers },
        payload: body.payload,
      });
    };
    const exe = Uint8Array.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff, 0, 0]);
    expect((await upload('ID_PROOF', exe, 'id.png', 'image/png')).statusCode).toBe(400);
    expect((await upload('ID_PROOF', samplePdf, 'id.pdf', 'application/pdf')).statusCode).toBe(200);
    const withDocs = await upload('DRIVING_LICENSE', samplePng, 'dl.png', 'image/png');
    expect(withDocs.json<MechanicProfile>().documents).toHaveLength(2);

    const photoBody = multipartFile(samplePng, 'me.png', 'image/png');
    const photo = await h.app.inject({
      method: 'POST',
      url: '/v1/mechanic/photo',
      headers: { ...asApp(cookie, testOrigins.mechanic), ...photoBody.headers },
      payload: photoBody.payload,
    });
    const photoUrl = photo.json<MechanicProfile>().photoUrl;
    expect(photoUrl).toBeTruthy();
    expect((await fetch(photoUrl!)).ok).toBe(true);

    const submitted = await app('POST', '/v1/mechanic/submit');
    expect(submitted.json<MechanicProfile>()).toMatchObject({
      verificationStatus: 'SUBMITTED',
      gaps: [],
    });
    const locked = await app('PUT', '/v1/mechanic/profile/identity', {
      displayName: 'Changed',
      phoneE164: '+919876543210',
    });
    expect(locked.statusCode).toBe(409);

    const mechanicId = submitted.json<MechanicProfile>().id;
    const admin = (method: 'GET' | 'POST', url: string, payload?: unknown) =>
      h.app.inject({
        method,
        url,
        headers: asApp(adminCookie, testOrigins.admin),
        ...(payload ? { payload } : {}),
      });

    const queue = await admin('GET', '/v1/admin/mechanics?status=SUBMITTED');
    expect(queue.json<Array<{ mechanicId: string }>>().map((q) => q.mechanicId)).toContain(
      mechanicId,
    );

    const detail = await admin('GET', `/v1/admin/mechanics/${mechanicId}`);
    const document = detail.json<AdminMechanicDetail>().documents[0]!;
    const signed = await admin(
      'POST',
      `/v1/admin/mechanics/${mechanicId}/documents/${document.id}/url`,
    );
    const fetched = await fetch(signed.json<{ url: string }>().url);
    expect(new Uint8Array(await fetched.arrayBuffer())).toEqual(samplePdf);

    const rejectWithoutReason = await admin('POST', `/v1/admin/mechanics/${mechanicId}/reject`, {});
    expect(rejectWithoutReason.statusCode).toBe(400);

    const approved = await admin('POST', `/v1/admin/mechanics/${mechanicId}/approve`);
    expect(approved.json<AdminMechanicDetail>().verificationStatus).toBe('APPROVED');
    expect(
      approved.json<AdminMechanicDetail>().documents.every((d) => d.reviewStatus === 'ACCEPTED'),
    ).toBe(true);

    const approveTwice = await admin('POST', `/v1/admin/mechanics/${mechanicId}/approve`);
    expect(approveTwice.statusCode).toBe(409);

    const logs = await admin('GET', `/v1/admin/audit-logs?entityId=${mechanicId}`);
    const actions = logs.json<{ items: AuditLogEntry[] }>().items.map((i) => i.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'mechanic.onboarding_started',
        'mechanic.submitted',
        'mechanic.approved',
      ]),
    );
    const docLogs = await admin('GET', `/v1/admin/audit-logs?entityType=mechanic_document`);
    expect(docLogs.json<{ items: AuditLogEntry[] }>().items[0]?.action).toBe(
      'admin.document.viewed',
    );
  });
});

describe('role boundaries', () => {
  it('keeps customers out of admin and mechanic endpoints, and anonymous users out of everything', async () => {
    const cookie = await verifiedSession(h, unique('nosy'));
    expect(
      (await h.app.inject({ method: 'GET', url: '/v1/admin/mechanics', headers: { cookie } }))
        .statusCode,
    ).toBe(403);
    expect(
      (await h.app.inject({ method: 'GET', url: '/v1/mechanic/profile', headers: { cookie } }))
        .statusCode,
    ).toBe(403);
    expect((await h.app.inject({ method: 'GET', url: '/v1/customer/vehicles' })).statusCode).toBe(
      401,
    );
    expect(
      (
        await h.app.inject({
          method: 'GET',
          url: '/v1/admin/audit-logs',
          headers: { cookie: adminCookie },
        })
      ).statusCode,
    ).toBe(200);
  });

  it('stops admins from using customer features', async () => {
    const res = await h.app.inject({
      method: 'GET',
      url: '/v1/customer/vehicles',
      headers: { cookie: adminCookie },
    });
    expect(res.statusCode).toBe(403);
  });
});
