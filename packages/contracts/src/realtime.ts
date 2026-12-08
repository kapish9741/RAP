import { z } from 'zod';

import { locationFixSchema } from './presence.js';

/** Rooms a client may ask to join; the server authorises every join (architecture §8.1). */
export const roomSchema = z
  .string()
  .regex(/^(request|booking):[0-9a-f-]{36}$|^admin$/, 'Unknown room');

export const roomJoinSchema = z.object({ room: roomSchema });
export const socketLocationSchema = locationFixSchema;

export type Ack = { ok: true } | { ok: false; code: string };

/** Server → client events. Payloads are hints: clients refetch over REST for the full state. */
export interface ServerToClientEvents {
  'offer:new': (p: { offerId: string }) => void;
  'offer:revoked': (p: { offerId: string; reason: 'TAKEN' | 'CANCELLED' | 'EXPIRED' }) => void;
  'request:status': (p: { requestId: string; status: string; bookingId?: string }) => void;
  'booking:status': (p: { bookingId: string; requestId?: string; status: string }) => void;
  'booking:location': (p: {
    bookingId: string;
    lat: number;
    lng: number;
    heading: number | null;
    at: string;
  }) => void;
  'booking:mechanic_stale': (p: { bookingId: string; sinceMs: number | null }) => void;
  'admin:alert': (p: { kind: string; [key: string]: unknown }) => void;
  'server:draining': () => void;
}

export interface ClientToServerEvents {
  'room:join': (p: { room: string }, ack: (r: Ack) => void) => void;
  'room:leave': (p: { room: string }, ack: (r: Ack) => void) => void;
  'location:update': (
    p: z.infer<typeof locationFixSchema>,
    ack: (r: Ack & { reason?: string }) => void,
  ) => void;
}
