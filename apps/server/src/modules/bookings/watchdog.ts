import { schema, eq, type Database } from '@roadside/database';

import type { JobQueue } from '../../infra/jobs.js';
import { rooms, type RealtimePublisher } from '../../infra/publisher.js';
import { enqueuePush } from '../push/push.js';
import { mechanicLivePosition } from './views.js';
import type { Redis } from 'ioredis';

/** While the mechanic is out on a job, their position should refresh every few seconds. */
const WATCHED = [
  'EN_ROUTE',
  'ARRIVED',
  'IN_SERVICE',
  'VEHICLE_LOADED',
  'IN_TRANSIT_TO_GARAGE',
  'DELIVERED',
];
export const STALE_CUSTOMER_MS = 3 * 60_000;
export const STALE_ADMIN_MS = 10 * 60_000;

/**
 * Mechanic disconnects mid-booking (architecture §13.2): after 3 minutes without a position the
 * customer is told (socket + push, once); after 10 minutes admin is alerted. Re-arms itself every
 * minute while the booking is active.
 */
export async function runBookingWatchdog(
  deps: {
    db: Database;
    redis: Redis;
    jobs: Pick<JobQueue, 'enqueue'>;
    publisher: RealtimePublisher;
    now?: () => number;
  },
  bookingId: string,
): Promise<'stopped' | 'ok' | 'stale' | 'escalated'> {
  const [row] = await deps.db
    .select({ booking: schema.bookings, request: schema.serviceRequests })
    .from(schema.bookings)
    .innerJoin(
      schema.serviceRequests,
      eq(schema.serviceRequests.id, schema.bookings.serviceRequestId),
    )
    .where(eq(schema.bookings.id, bookingId));
  if (!row || !WATCHED.includes(row.booking.status)) return 'stopped';

  const now = deps.now?.() ?? Date.now();
  const live = await mechanicLivePosition(deps.redis, row.booking.mechanicId);
  const age = live ? now - Date.parse(live.at) : Number.POSITIVE_INFINITY;
  const outcome: 'ok' | 'stale' | 'escalated' =
    age > STALE_ADMIN_MS ? 'escalated' : age > STALE_CUSTOMER_MS ? 'stale' : 'ok';

  await deps.db.transaction(async (tx) => {
    if (outcome !== 'ok') {
      await enqueuePush(deps.jobs, tx, {
        target: row.request.customerUserId
          ? { userId: row.request.customerUserId }
          : { guestContactId: row.request.guestContactId! },
        kind: 'MECHANIC_STALE',
        url: `/request/${row.request.id}`,
        dedupeKey: `stale:${bookingId}`,
      });
    }
    const minute = Math.floor(now / 60_000);
    await deps.jobs.enqueue(
      'booking.watchdog',
      { bookingId },
      { tx, startAfterSeconds: 60, singletonKey: `watchdog:${bookingId}:${minute}` },
    );
  });

  if (outcome !== 'ok')
    deps.publisher.toRoom(rooms.booking(bookingId), 'booking:mechanic_stale', {
      bookingId,
      sinceMs: Number.isFinite(age) ? age : null,
    });
  if (outcome === 'escalated')
    deps.publisher.toRoom(rooms.admin, 'admin:alert', { kind: 'MECHANIC_SILENT', bookingId });
  return outcome;
}
