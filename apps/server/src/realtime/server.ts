import type { Server as HttpServer } from 'node:http';

import { createAdapter } from '@socket.io/redis-adapter';
import { Server, type Socket } from 'socket.io';

import { can, type Principal } from '@roadside/auth';
import {
  roomJoinSchema,
  socketLocationSchema,
  type Ack,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@roadside/contracts';

import type { AppContext } from '../context.js';
import { originAuthValid } from '../infra/origin-auth.js';
import { rooms } from '../infra/publisher.js';
import { createRedis } from '../infra/redis.js';
import { loadBookingFor } from '../modules/bookings/bookings.js';
import { resolvePrincipal, toFetchHeaders } from '../modules/identity/principal.js';
import { ingestLocation } from '../modules/presence/presence.js';
import { loadRequestFor } from '../modules/requests/requests.js';
import { TokenBucket } from './token-bucket.js';

interface SocketData {
  principal: Principal;
  bucket: TokenBucket;
}

type AppSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

/** Rooms are authorised on every join, never trusted from the client (architecture §8.1). */
async function canJoin(ctx: AppContext, principal: Principal, room: string): Promise<boolean> {
  if (room === rooms.admin) return can(principal, 'admin:dashboard');
  const [kind, id] = room.split(':') as [string, string];
  try {
    if (kind === 'request') {
      await loadRequestFor(ctx.db.db, principal, id);
      return true;
    }
    if (kind === 'booking') {
      await loadBookingFor(ctx.db.db, principal, id);
      return true;
    }
  } catch {
    return false; // not found or not theirs: same answer either way
  }
  return false;
}

export interface RealtimeServer {
  io: Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
  close: () => Promise<void>;
}

export function attachRealtime(httpServer: HttpServer, ctx: AppContext): RealtimeServer {
  const pub = createRedis(ctx.env.REDIS_URL, ctx.logger, 'socket-pub', {
    queueWhileDisconnected: true,
  });
  const sub = createRedis(ctx.env.REDIS_URL, ctx.logger, 'socket-sub', {
    queueWhileDisconnected: true,
  });
  const presenceDeps = { db: ctx.db.db, redis: ctx.redis, logger: ctx.logger };

  const io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    SocketData
  >(httpServer, {
    path: '/socket.io',
    // WebSocket only: no sticky sessions needed behind the proxy or across instances (ADR-0007).
    transports: ['websocket'],
    pingInterval: 25_000,
    pingTimeout: 20_000,
    maxHttpBufferSize: 16 * 1024,
    cors: { origin: ctx.origins, credentials: true },
    // CORS does not apply to WebSockets, so the browser Origin is checked here. Without it, any
    // site could open a socket that carries the user's cookie (cross-site WebSocket hijacking).
    // Upgrades skip Fastify's hooks, so the proxy lock (ADR-0011) is enforced here as well.
    allowRequest: (request, callback) => {
      const origin = request.headers.origin;
      const viaProxy =
        !ctx.env.ORIGIN_AUTH_SECRET ||
        originAuthValid(request.headers['x-origin-auth'], ctx.env.ORIGIN_AUTH_SECRET);
      callback(null, viaProxy && origin !== undefined && ctx.origins.includes(origin));
    },
    adapter: createAdapter(pub, sub),
  });

  io.use((socket, next) => {
    const auth = socket.handshake.auth as { guestToken?: unknown };
    const guestToken = typeof auth.guestToken === 'string' ? auth.guestToken : undefined;
    resolvePrincipal(
      { auth: ctx.auth, db: ctx.db.db },
      { headers: toFetchHeaders(socket.handshake.headers), guestToken },
    )
      .then((resolved) => {
        if (!resolved) return next(new Error('UNAUTHENTICATED'));
        socket.data.principal = resolved.principal;
        // 20 events burst, refilling 2 per second: plenty for 3–25 s location cadence.
        socket.data.bucket = new TokenBucket(20, 2);
        next();
      })
      .catch((err: unknown) => {
        ctx.logger.error({ err }, 'socket auth failed');
        next(new Error('INTERNAL'));
      });
  });

  io.on('connection', (socket: AppSocket) => {
    const { principal } = socket.data;
    if (principal.kind === 'user') void socket.join(rooms.user(principal.userId));
    // Guests are scoped to one request: put them in its room straight away.
    if (principal.kind === 'guest') void socket.join(rooms.request(principal.serviceRequestId));

    const limited = (reply: (r: Ack) => void) => {
      if (socket.data.bucket.take()) return false;
      reply({ ok: false, code: 'RATE_LIMITED' });
      return true;
    };
    const safe = <T>(ack: unknown): ((r: T) => void) =>
      typeof ack === 'function' ? (ack as (r: T) => void) : () => undefined;

    socket.on('room:join', (payload, ack) => {
      const reply = safe<Ack>(ack);
      if (limited(reply)) return;
      const parsed = roomJoinSchema.safeParse(payload);
      if (!parsed.success) return reply({ ok: false, code: 'VALIDATION' });
      void canJoin(ctx, principal, parsed.data.room).then((allowed) => {
        if (!allowed) return reply({ ok: false, code: 'FORBIDDEN' });
        void socket.join(parsed.data.room);
        reply({ ok: true });
      });
    });

    socket.on('room:leave', (payload, ack) => {
      const reply = safe<Ack>(ack);
      const parsed = roomJoinSchema.safeParse(payload);
      if (!parsed.success) return reply({ ok: false, code: 'VALIDATION' });
      void socket.leave(parsed.data.room);
      reply({ ok: true });
    });

    // Location and heartbeat in one event; same rules as the REST fallback (architecture §6.2).
    socket.on('location:update', (payload, ack) => {
      const reply = safe<Ack & { reason?: string }>(ack);
      if (limited(reply)) return;
      if (principal.kind !== 'user' || !can(principal, 'mechanic:presence'))
        return reply({ ok: false, code: 'FORBIDDEN' });
      const parsed = socketLocationSchema.safeParse(payload);
      if (!parsed.success) return reply({ ok: false, code: 'VALIDATION' });
      ingestLocation(presenceDeps, principal.userId, parsed.data, {
        onShared: (bookingId, fix, at) =>
          ctx.publisher.toRoom(rooms.booking(bookingId), 'booking:location', {
            bookingId,
            lat: fix.lat,
            lng: fix.lng,
            heading: fix.heading ?? null,
            at: new Date(at).toISOString(),
          }),
      })
        .then((result) =>
          reply(
            result.accepted
              ? { ok: true, reason: result.reason }
              : { ok: false, code: result.reason, reason: result.reason },
          ),
        )
        .catch((err: unknown) => {
          ctx.logger.warn({ err }, 'socket location failed');
          reply({ ok: false, code: 'INTERNAL' });
        });
    });
  });

  return {
    io,
    async close() {
      io.emit('server:draining');
      await io.close();
      pub.disconnect();
      sub.disconnect();
    },
  };
}
