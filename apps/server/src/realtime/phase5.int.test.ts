import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { BookingMechanicView, OfferView, RequestView } from '@roadside/contracts';
import { eq, schema, sql } from '@roadside/database';
import type { PushSender } from '@roadside/notifications';

import { runBookingWatchdog } from '../modules/bookings/watchdog.js';
import { deliverPush, subscribe } from '../modules/push/push.js';
import {
  asApp,
  guestRequest,
  idem,
  onlineMechanic,
  sonipatFix,
  startHarness,
  testOrigins,
  waitFor,
  type Harness,
} from '../test/harness.js';

let h: Harness;
const sockets: Socket[] = [];

beforeAll(async () => {
  h = await startHarness();
});
afterEach(async () => {
  sockets.splice(0).forEach((s) => s.disconnect());
  await h.ctx.redis.flushdb();
  await h.ctx.db.db.execute(
    sql`UPDATE mechanic_profiles SET last_location_at = now() - interval '1 day'`,
  );
});
afterAll(async () => {
  await h.close();
});

function open(origin: string, opts: { cookie?: string; guestToken?: string }): Promise<Socket> {
  const socket = connect(h.baseUrl, {
    transports: ['websocket'],
    extraHeaders: { origin, ...(opts.cookie ? { cookie: opts.cookie } : {}) },
    auth: opts.guestToken ? { guestToken: opts.guestToken } : {},
    reconnection: false,
    forceNew: true,
  });
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function next<T>(socket: Socket, event: string, timeoutMs = 15_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event}`)), timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function assignedJob(name: string) {
  const m = await onlineMechanic(h, name);
  const created = (await guestRequest(h)).json<{ request: RequestView; guestToken: string }>();
  const offer = await waitFor(
    async () => {
      const res = await h.app.inject({
        method: 'GET',
        url: '/v1/mechanic/offers',
        headers: { cookie: m.cookie },
      });
      return res.json<OfferView[]>()[0];
    },
    15_000,
    'offer',
  );
  return { m, created, offer };
}

describe('live updates over sockets', () => {
  it('tells a guest the moment their request is assigned', async () => {
    const { m, created, offer } = await assignedJob('Pusher');
    const guest = await open(testOrigins.customer, { guestToken: created.guestToken });
    const status = next<{ status: string; bookingId: string }>(guest, 'request:status');
    await h.app.inject({
      method: 'POST',
      url: `/v1/offers/${offer.id}/accept`,
      headers: { ...asApp(m.cookie, testOrigins.mechanic), ...idem() },
    });
    expect(await status).toMatchObject({ status: 'ASSIGNED' });
  });

  it("streams the mechanic's location to the customer's booking room, and not to strangers", async () => {
    const { m, created, offer } = await assignedJob('Streamer');
    const accepted = await h.app.inject({
      method: 'POST',
      url: `/v1/offers/${offer.id}/accept`,
      headers: { ...asApp(m.cookie, testOrigins.mechanic), ...idem() },
    });
    const bookingId = accepted.json<BookingMechanicView>().id;

    const guest = await open(testOrigins.customer, { guestToken: created.guestToken });
    expect(await guest.emitWithAck('room:join', { room: `booking:${bookingId}` })).toEqual({
      ok: true,
    });

    const stranger = (await guestRequest(h)).json<{ guestToken: string }>();
    const other = await open(testOrigins.customer, { guestToken: stranger.guestToken });
    expect(await other.emitWithAck('room:join', { room: `booking:${bookingId}` })).toEqual({
      ok: false,
      code: 'FORBIDDEN',
    });

    const mechanicSocket = await open(testOrigins.mechanic, { cookie: m.cookie });
    const location = next<{ bookingId: string; lat: number }>(guest, 'booking:location');
    // Back-date the previous fix by 20 s (both clocks) so this one is past the throttle and a
    // plausible ~155 m move, then send over the socket.
    await h.ctx.redis.del(`p:${m.mechanicId}`);
    await h.app.inject({
      method: 'POST',
      url: '/v1/mechanic/presence',
      headers: asApp(m.cookie, testOrigins.mechanic),
      payload: { online: true, fix: sonipatFix() },
    });
    const presence = JSON.parse((await h.ctx.redis.get(`p:${m.mechanicId}`))!) as {
      serverTs: number;
      deviceTs: number;
    };
    await h.ctx.redis.set(
      `p:${m.mechanicId}`,
      JSON.stringify({
        ...presence,
        serverTs: presence.serverTs - 20_000,
        deviceTs: presence.deviceTs - 20_000,
      }),
      'EX',
      90,
    );
    const ack: unknown = await mechanicSocket.emitWithAck(
      'location:update',
      sonipatFix({ lat: 28.9945, recordedAt: Date.now() }),
    );
    expect(ack).toMatchObject({ ok: true });
    expect(await location).toMatchObject({ bookingId, lat: 28.9945 });
  });

  it('rate-limits a flooding socket', async () => {
    const created = (await guestRequest(h)).json<{ request: RequestView; guestToken: string }>();
    const guest = await open(testOrigins.customer, { guestToken: created.guestToken });
    const replies = await Promise.all(
      Array.from(
        { length: 30 },
        () =>
          guest.emitWithAck('room:join', { room: `request:${created.request.id}` }) as Promise<{
            ok: boolean;
            code?: string;
          }>,
      ),
    );
    expect(replies.filter((r) => r.code === 'RATE_LIMITED').length).toBeGreaterThan(0);
  });
});

describe('web push', () => {
  it('queues a push for the customer in the same transaction as the assignment', async () => {
    const { m, offer } = await assignedJob('Queued');
    await h.app.inject({
      method: 'POST',
      url: `/v1/offers/${offer.id}/accept`,
      headers: { ...asApp(m.cookie, testOrigins.mechanic), ...idem() },
    });
    const { rows } = await h.ctx.db.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'push.send' AND data->>'kind' = 'BOOKING_ASSIGNED'`,
    );
    expect(rows[0]!.n).toBeGreaterThanOrEqual(1);
  });

  it('sends to every live subscription and revokes ones the push service says are gone', async () => {
    const created = (await guestRequest(h)).json<{ request: RequestView }>();
    const [req] = await h.ctx.db.db
      .select()
      .from(schema.serviceRequests)
      .where(eq(schema.serviceRequests.id, created.request.id));
    const guest = {
      kind: 'guest' as const,
      guestContactId: req!.guestContactId!,
      serviceRequestId: req!.id,
    };
    const base = { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22), locale: 'hi' as const };
    await subscribe(h.ctx.db.db, guest, { ...base, endpoint: 'https://push.example/alive' });
    await subscribe(h.ctx.db.db, guest, { ...base, endpoint: 'https://push.example/gone' });

    const sent: Array<{ endpoint: string; title: string }> = [];
    const sender: PushSender = {
      publicKey: 'k',
      send: async (sub, payload) => {
        sent.push({ endpoint: sub.endpoint, title: (payload as { title: string }).title });
        return sub.endpoint.endsWith('gone') ? { status: 'gone' } : { status: 'sent' };
      },
    };
    await deliverPush(
      { db: h.ctx.db.db, sender, logger: h.ctx.logger },
      { guestContactId: guest.guestContactId, kind: 'MECHANIC_ARRIVED', url: '/', topic: null },
    );
    expect(sent).toHaveLength(2);
    expect(sent[0]!.title).toBe('आपका मैकेनिक पहुँच गया'); // subscriber's locale
    const subs = await h.ctx.db.db
      .select()
      .from(schema.pushSubscriptions)
      .where(eq(schema.pushSubscriptions.guestContactId, guest.guestContactId));
    expect(subs.find((s) => s.endpoint.endsWith('gone'))?.revokedAt).not.toBeNull();
    expect(subs.find((s) => s.endpoint.endsWith('alive'))?.lastSuccessAt).not.toBeNull();
  });
});

describe('booking watchdog', () => {
  it('flags a silent mechanic to the customer after 3 minutes and to admin after 10, and stops when the job ends', async () => {
    const { m, offer } = await assignedJob('Silent');
    const accepted = await h.app.inject({
      method: 'POST',
      url: `/v1/offers/${offer.id}/accept`,
      headers: { ...asApp(m.cookie, testOrigins.mechanic), ...idem() },
    });
    const bookingId = accepted.json<BookingMechanicView>().id;
    await h.app.inject({
      method: 'POST',
      url: `/v1/bookings/${bookingId}/transitions`,
      headers: { ...asApp(m.cookie, testOrigins.mechanic), ...idem() },
      payload: { event: 'START_TRAVEL' },
    });

    const deps = {
      db: h.ctx.db.db,
      redis: h.ctx.redis,
      jobs: h.ctx.jobs,
      publisher: h.ctx.publisher,
    };
    const now = Date.now();
    expect(await runBookingWatchdog({ ...deps, now: () => now }, bookingId)).toBe('ok');
    expect(await runBookingWatchdog({ ...deps, now: () => now + 4 * 60_000 }, bookingId)).toBe(
      'stale',
    );
    expect(await runBookingWatchdog({ ...deps, now: () => now + 11 * 60_000 }, bookingId)).toBe(
      'escalated',
    );

    await h.ctx.db.db
      .update(schema.bookings)
      .set({ status: 'COMPLETED' })
      .where(eq(schema.bookings.id, bookingId));
    expect(await runBookingWatchdog(deps, bookingId)).toBe('stopped');
  });
});
