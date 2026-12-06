import type { Server as HttpServer } from 'node:http';

import { createAdapter } from '@socket.io/redis-adapter';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';

import { can, type Principal } from '@roadside/auth';

import type { AppContext } from '../context.js';
import { rooms } from '../infra/publisher.js';
import { createRedis } from '../infra/redis.js';
import { resolvePrincipal, toFetchHeaders } from '../modules/identity/principal.js';

interface SocketData {
  principal: Principal;
}

/** Server-to-client events. The full typed event map moves to @roadside/contracts in Phase 5. */
interface ServerToClientEvents {
  'server:draining': () => void;
}

type Ack = (response: { ok: true } | { ok: false; code: string }) => void;

const roomJoinSchema = z.object({ room: z.string().min(1).max(100) });

/** Phase 1 knows only personal and admin rooms; booking and mechanic rooms arrive in Phase 5. */
function canJoin(principal: Principal, room: string): boolean {
  if (room === rooms.admin) return can(principal, 'admin:dashboard');
  if (principal.kind === 'user') return room === rooms.user(principal.userId);
  return false;
}

export interface RealtimeServer {
  io: Server;
  close: () => Promise<void>;
}

export function attachRealtime(httpServer: HttpServer, ctx: AppContext): RealtimeServer {
  const pub = createRedis(ctx.env.REDIS_URL, ctx.logger, 'socket-pub', {
    queueWhileDisconnected: true,
  });
  const sub = createRedis(ctx.env.REDIS_URL, ctx.logger, 'socket-sub', {
    queueWhileDisconnected: true,
  });

  const io = new Server<
    Record<string, never>,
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
    allowRequest: (request, callback) => {
      const origin = request.headers.origin;
      callback(null, origin !== undefined && ctx.origins.includes(origin));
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
        next();
      })
      .catch((err: unknown) => {
        ctx.logger.error({ err }, 'socket auth failed');
        next(new Error('INTERNAL'));
      });
  });

  io.on('connection', (socket: Socket) => {
    const principal = (socket.data as SocketData).principal;
    if (principal.kind === 'user') void socket.join(rooms.user(principal.userId));

    socket.on('room:join', (payload: unknown, ack?: Ack) => {
      const reply: Ack = typeof ack === 'function' ? ack : () => undefined;
      const parsed = roomJoinSchema.safeParse(payload);
      if (!parsed.success) return reply({ ok: false, code: 'VALIDATION' });
      if (!canJoin(principal, parsed.data.room)) return reply({ ok: false, code: 'FORBIDDEN' });
      void socket.join(parsed.data.room);
      reply({ ok: true });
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
