import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { eq, schema, sql } from '@roadside/database';

import {
  approvedMechanic,
  asApp,
  sonipatFix,
  startHarness,
  testOrigins,
  verifiedSession,
  type Harness,
} from '../../test/harness.js';
import {
  deleteOldLocations,
  ingestLocation,
  sweepStalePresence,
  type PresenceDeps,
} from './presence.js';

let h: Harness;
let deps: PresenceDeps;
const CRON_SECRET = 'c'.repeat(64);

beforeAll(async () => {
  h = await startHarness({ CRON_SECRET });
  deps = { db: h.ctx.db.db, redis: h.ctx.redis, logger: h.ctx.logger };
});
afterAll(async () => {
  await h.close();
});

const post = (cookie: string, url: string, payload: Record<string, unknown>) =>
  h.app.inject({ method: 'POST', url, headers: asApp(cookie, testOrigins.mechanic), payload });

async function profile(mechanicId: string) {
  const [row] = await h.ctx.db.db
    .select()
    .from(schema.mechanicProfiles)
    .where(eq(schema.mechanicProfiles.id, mechanicId));
  return row!;
}

describe('going online and offline', () => {
  it('lets only approved mechanics go online', async () => {
    const cookie = await verifiedSession(h, `draft-${Date.now()}@example.com`);
    await post(cookie, '/v1/mechanic/onboarding', {});
    const res = await post(cookie, '/v1/mechanic/presence', { online: true, fix: sonipatFix() });
    expect(res.statusCode).toBe(403);
  });

  it('records presence in Redis and the position in Postgres, then clears both when going offline', async () => {
    const m = await approvedMechanic(h, 'Online');
    const online = await post(m.cookie, '/v1/mechanic/presence', {
      online: true,
      fix: sonipatFix(),
    });
    expect(online.json()).toMatchObject({ online: true, dispatchable: true });
    expect(await h.ctx.redis.exists(`p:${m.mechanicId}`)).toBe(1);
    const row = await profile(m.mechanicId);
    expect(row.lastLocation?.lat).toBeCloseTo(28.9931, 4);
    expect(row.lastLocationAt!.getTime()).toBeGreaterThan(Date.now() - 10_000);

    const offline = await post(m.cookie, '/v1/mechanic/presence', { online: false });
    expect(offline.json()).toMatchObject({ online: false });
    expect(await h.ctx.redis.exists(`p:${m.mechanicId}`)).toBe(0);
    expect((await profile(m.mechanicId)).lastLocationAt!.getTime()).toBeLessThan(
      Date.now() - 3600_000,
    );
    const open = await h.ctx.db.db
      .select()
      .from(schema.mechanicPresenceSessions)
      .where(
        sql`${schema.mechanicPresenceSessions.mechanicId} = ${m.mechanicId} AND offline_at IS NULL`,
      );
    expect(open).toHaveLength(0);
  });

  it('refuses to go online from outside the service region', async () => {
    const m = await approvedMechanic(h, 'Delhi');
    const res = await post(m.cookie, '/v1/mechanic/presence', {
      online: true,
      fix: sonipatFix({ lat: 28.6139, lng: 77.209 }),
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('location ingest', () => {
  it('throttles, detects teleports, and flags repeat offenders for review', async () => {
    const m = await approvedMechanic(h, 'Mover');
    const t0 = Date.now();
    await post(m.cookie, '/v1/mechanic/presence', {
      online: true,
      fix: sonipatFix({ recordedAt: t0 }),
    });

    const at = (ms: number) => ({ ...deps, now: () => t0 + ms });
    expect(
      (await ingestLocation(at(2_000), m.userId, sonipatFix({ recordedAt: t0 + 2_000 }))).reason,
    ).toBe('THROTTLED');
    expect(
      (
        await ingestLocation(
          at(12_000),
          m.userId,
          sonipatFix({ lat: 28.9935, recordedAt: t0 + 12_000 }),
        )
      ).reason,
    ).toBe('OK');

    for (let i = 1; i <= 3; i++) {
      const jump = await ingestLocation(
        at(12_000 + i * 11_000),
        m.userId,
        sonipatFix({ lat: 29.1, recordedAt: t0 + 12_000 + i * 11_000 }),
      );
      expect(jump.reason).toBe('IMPLAUSIBLE');
    }
    const flags = await h.ctx.db.db
      .select()
      .from(schema.mechanicLocationFlags)
      .where(eq(schema.mechanicLocationFlags.mechanicId, m.mechanicId));
    expect(flags.map((f) => f.kind)).toEqual(['TELEPORT', 'TELEPORT', 'TELEPORT']);
    expect((await profile(m.mechanicId)).isFlagged).toBe(true);
  });

  it('reports NOT_ONLINE for updates from an offline mechanic', async () => {
    const m = await approvedMechanic(h, 'Asleep');
    const res = await post(m.cookie, '/v1/mechanic/location', sonipatFix());
    expect(res.json()).toMatchObject({ accepted: false, reason: 'NOT_ONLINE' });
  });
});

describe('background maintenance', () => {
  it('closes sessions whose Redis presence expired', async () => {
    const m = await approvedMechanic(h, 'Vanished');
    await post(m.cookie, '/v1/mechanic/presence', { online: true, fix: sonipatFix() });
    await h.ctx.redis.del(`p:${m.mechanicId}`); // what the 90 s TTL does when the phone goes quiet
    expect(await sweepStalePresence(deps)).toBeGreaterThanOrEqual(1);
    const [session] = await h.ctx.db.db
      .select()
      .from(schema.mechanicPresenceSessions)
      .where(eq(schema.mechanicPresenceSessions.mechanicId, m.mechanicId));
    expect(session?.offlineReason).toBe('TTL_EXPIRED');
  });

  it('deletes trail points older than the retention period only', async () => {
    const m = await approvedMechanic(h, 'Trail');
    const point = {
      mechanicId: m.mechanicId,
      location: { lat: 28.99, lng: 77.01 },
      accuracyM: 10,
      recordedAt: new Date(),
    };
    await h.ctx.db.db.insert(schema.mechanicLocations).values([
      { ...point, receivedAt: new Date(Date.now() - 40 * 86400_000) },
      { ...point, receivedAt: new Date() },
    ]);
    expect(await deleteOldLocations(h.ctx.db.db, 30)).toBe(1);
  });

  it('accepts the daily cron call only with the secret', async () => {
    expect((await h.app.inject({ method: 'POST', url: '/internal/cron/daily' })).statusCode).toBe(
      403,
    );
    const ok = await h.app.inject({
      method: 'POST',
      url: '/internal/cron/daily',
      headers: { 'x-cron-secret': CRON_SECRET },
    });
    expect(ok.statusCode).toBe(202);
  });
});

describe('suspension', () => {
  it('forces a suspended mechanic offline immediately', async () => {
    const m = await approvedMechanic(h, 'Suspended');
    await post(m.cookie, '/v1/mechanic/presence', { online: true, fix: sonipatFix() });
    const { createAdmin } = await import('../identity/create-admin.js');
    const email = `ops-${Date.now()}@example.com`;
    await createAdmin(h.ctx.db.db, { email, name: 'Ops', password: 'a-long-admin-password' });
    const signIn = await h.app.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      payload: { email, password: 'a-long-admin-password' },
    });
    const adminCookie = (signIn.headers['set-cookie'] as string[])
      .map((c) => c.split(';')[0])
      .join('; ');

    const live = await h.app.inject({
      method: 'GET',
      url: '/v1/admin/live/mechanics',
      headers: { cookie: adminCookie },
    });
    expect(live.json<Array<{ mechanicId: string }>>().map((x) => x.mechanicId)).toContain(
      m.mechanicId,
    );

    const suspend = await h.app.inject({
      method: 'POST',
      url: `/v1/admin/mechanics/${m.mechanicId}/suspend`,
      headers: asApp(adminCookie, testOrigins.admin),
      payload: { reason: 'Repeated no-shows' },
    });
    expect(suspend.statusCode).toBe(200);
    expect(await h.ctx.redis.exists(`p:${m.mechanicId}`)).toBe(0);
    const again = await post(m.cookie, '/v1/mechanic/presence', {
      online: true,
      fix: sonipatFix(),
    });
    expect(again.statusCode).toBe(403);
  });
});
