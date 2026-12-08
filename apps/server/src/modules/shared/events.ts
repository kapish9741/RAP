import { can, type Principal } from '@roadside/auth';
import { schema, type Database } from '@roadside/database';

type RequestStatus = (typeof schema.serviceRequests.$inferSelect)['status'];
type BookingStatus = (typeof schema.bookings.$inferSelect)['status'];

export function actorOf(principal: Principal): {
  actorType: 'USER' | 'GUEST' | 'SYSTEM' | 'ADMIN';
  actorId: string | null;
} {
  switch (principal.kind) {
    case 'system':
      return { actorType: 'SYSTEM', actorId: null };
    case 'guest':
      return { actorType: 'GUEST', actorId: principal.guestContactId };
    case 'user':
      return {
        actorType: can(principal, 'admin:dashboard') ? 'ADMIN' : 'USER',
        actorId: principal.userId,
      };
  }
}

/** Append-only history of every request transition (who, when, why). */
export async function recordRequestEvent(
  tx: Database,
  e: {
    requestId: string;
    from: RequestStatus | null;
    to: RequestStatus;
    principal: Principal;
    reason?: string | null;
    payload?: object;
  },
) {
  await tx.insert(schema.serviceRequestEvents).values({
    serviceRequestId: e.requestId,
    fromStatus: e.from,
    toStatus: e.to,
    ...actorOf(e.principal),
    reason: e.reason ?? null,
    payload: e.payload ?? null,
  });
}

export async function recordBookingEvent(
  tx: Database,
  e: {
    bookingId: string;
    from: BookingStatus | null;
    to: BookingStatus;
    principal: Principal;
    reason?: string | null;
    payload?: object;
  },
) {
  await tx.insert(schema.bookingEvents).values({
    bookingId: e.bookingId,
    fromStatus: e.from,
    toStatus: e.to,
    ...actorOf(e.principal),
    reason: e.reason ?? null,
    payload: e.payload ?? null,
  });
}

export const SYSTEM: Principal = { kind: 'system' };
