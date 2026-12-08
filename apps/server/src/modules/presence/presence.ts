import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

import type { LiveMechanic, LocationAck, LocationFix, PresenceState } from '@roadside/contracts';
import {
  SONIPAT_SERVICE_REGION,
  checkPlausibility,
  haversineM,
  isDispatchable,
  type LocationFix as DomainFix,
} from '@roadside/domain';
import { and, eq, gt, isNull, schema, sql, type Database } from '@roadside/database';

import { AppError } from '../../errors.js';

/** Presence lives in Redis for 90 s and is refreshed by every accepted fix or heartbeat (ADR-0004). */
export const PRESENCE_TTL_S = 90;
/** Postgres copy of the position, used by PostGIS search, is written at most once a minute. */
export const PG_SYNC_INTERVAL_MS = 60_000;
export const MIN_INTERVAL_IDLE_MS = 10_000;
export const MIN_INTERVAL_EN_ROUTE_MS = 3_000;
const FLAGS_BEFORE_REVIEW = 3;

const presenceKey = (mechanicId: string) => `p:${mechanicId}`;

/** One string per mechanic keeps presence to a single Redis command per update. */
interface PresenceValue {
  lat: number;
  lng: number;
  acc: number;
  deviceTs: number;
  serverTs: number;
  pgSyncedAt: number;
  dispatchable: boolean;
  /** Last sampled trail point during an active booking. */
  trail?: { lat: number; lng: number; ts: number } | undefined;
}

/** Trail sampling during active bookings: at most one point per 15 s or per 50 m moved. */
const TRAIL_MIN_INTERVAL_MS = 15_000;
const TRAIL_MIN_DISTANCE_M = 50;

async function activeBooking(db: Database, mechanicId: string) {
  const [row] = await db
    .select({ id: schema.bookings.id, status: schema.bookings.status })
    .from(schema.bookings)
    .where(
      and(
        eq(schema.bookings.mechanicId, mechanicId),
        sql`${schema.bookings.status} IN ('ASSIGNED','EN_ROUTE','ARRIVED','IN_SERVICE','VEHICLE_LOADED','IN_TRANSIT_TO_GARAGE','DELIVERED')`,
      ),
    )
    .limit(1);
  return row ?? null;
}

export interface PresenceDeps {
  db: Database;
  redis: Redis;
  logger: Logger;
  now?: () => number;
}

type MechanicRow = typeof schema.mechanicProfiles.$inferSelect;

async function readPresence(
  deps: PresenceDeps,
  mechanicId: string,
): Promise<PresenceValue | null | 'unavailable'> {
  try {
    const raw = await deps.redis.get(presenceKey(mechanicId));
    return raw ? (JSON.parse(raw) as PresenceValue) : null;
  } catch (err) {
    deps.logger.warn({ err }, 'presence read failed; degrading to Postgres');
    return 'unavailable';
  }
}

async function writePresence(
  deps: PresenceDeps,
  mechanicId: string,
  value: PresenceValue,
): Promise<void> {
  try {
    await deps.redis.set(presenceKey(mechanicId), JSON.stringify(value), 'EX', PRESENCE_TTL_S);
  } catch (err) {
    deps.logger.warn({ err }, 'presence write failed; Postgres location still updated');
  }
}

async function mechanicForUser(db: Database, userId: string): Promise<MechanicRow> {
  const [row] = await db
    .select()
    .from(schema.mechanicProfiles)
    .where(eq(schema.mechanicProfiles.userId, userId));
  if (!row) throw new AppError('NOT_FOUND', 'Mechanic profile not found');
  return row;
}

async function syncPostgres(db: Database, mechanicId: string, fix: DomainFix): Promise<void> {
  await db
    .update(schema.mechanicProfiles)
    .set({
      lastLocation: { lat: fix.lat, lng: fix.lng },
      lastLocationAt: sql`now()`,
      lastLocationAccuracyM: Math.round(fix.accuracyM),
    })
    .where(eq(schema.mechanicProfiles.id, mechanicId));
}

async function recordFlags(
  db: Database,
  mechanicId: string,
  flags: string[],
  fix: DomainFix,
  speedMps?: number,
) {
  const reviewable = flags.filter(
    (f): f is 'TELEPORT' | 'OUT_OF_REGION' | 'CLOCK_SKEW' => f !== 'LOW_ACCURACY',
  );
  if (reviewable.length === 0) return;
  await db.insert(schema.mechanicLocationFlags).values(
    reviewable.map((kind) => ({
      mechanicId,
      kind,
      details: {
        lat: fix.lat,
        lng: fix.lng,
        accuracyM: fix.accuracyM,
        speedMps: speedMps ?? null,
      },
    })),
  );
  const [recent] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.mechanicLocationFlags)
    .where(
      and(
        eq(schema.mechanicLocationFlags.mechanicId, mechanicId),
        gt(schema.mechanicLocationFlags.createdAt, sql`now() - interval '24 hours'`),
      ),
    );
  if ((recent?.n ?? 0) >= FLAGS_BEFORE_REVIEW) {
    await db
      .update(schema.mechanicProfiles)
      .set({ isFlagged: true })
      .where(eq(schema.mechanicProfiles.id, mechanicId));
  }
}

function toDomainFix(fix: LocationFix): DomainFix {
  return { lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracyM, recordedAt: fix.recordedAt };
}

function state(value: PresenceValue | null, minIntervalMs = MIN_INTERVAL_IDLE_MS): PresenceState {
  return {
    online: value !== null,
    dispatchable: value?.dispatchable ?? false,
    lastFixAt: value ? new Date(value.serverTs).toISOString() : null,
    minIntervalMs,
  };
}

export async function goOnline(
  deps: PresenceDeps,
  userId: string,
  fix: LocationFix,
): Promise<PresenceState> {
  const now = deps.now?.() ?? Date.now();
  const mechanic = await mechanicForUser(deps.db, userId);
  if (!isDispatchable(mechanic.verificationStatus)) {
    throw new AppError('FORBIDDEN', 'Only verified mechanics can go online');
  }
  const domainFix = toDomainFix(fix);
  const check = checkPlausibility(domainFix, { serverNow: now, region: SONIPAT_SERVICE_REGION });
  if (!check.accept) {
    await recordFlags(deps.db, mechanic.id, check.flags, domainFix);
    throw new AppError('VALIDATION', 'Your location could not be verified', {
      location: check.flags,
    });
  }

  await deps.db.transaction(async (tx) => {
    await tx
      .insert(schema.mechanicPresenceSessions)
      .values({ mechanicId: mechanic.id })
      .onConflictDoNothing();
    if (check.dispatchable) await syncPostgres(tx, mechanic.id, domainFix);
  });
  const value: PresenceValue = {
    lat: fix.lat,
    lng: fix.lng,
    acc: fix.accuracyM,
    deviceTs: fix.recordedAt,
    serverTs: now,
    pgSyncedAt: check.dispatchable ? now : 0,
    dispatchable: check.dispatchable,
  };
  await writePresence(deps, mechanic.id, value);
  return state(value);
}

async function closeSession(
  db: Database,
  mechanicId: string,
  reason: 'MANUAL' | 'TTL_EXPIRED' | 'ADMIN' | 'SUSPENDED',
) {
  await db
    .update(schema.mechanicPresenceSessions)
    .set({ offlineAt: sql`now()`, offlineReason: reason })
    .where(
      and(
        eq(schema.mechanicPresenceSessions.mechanicId, mechanicId),
        isNull(schema.mechanicPresenceSessions.offlineAt),
      ),
    );
  // Expire the Postgres position too, so PostGIS search can't pick an offline mechanic.
  await db
    .update(schema.mechanicProfiles)
    .set({ lastLocationAt: sql`now() - interval '1 day'` })
    .where(eq(schema.mechanicProfiles.id, mechanicId));
}

export async function goOffline(deps: PresenceDeps, userId: string): Promise<PresenceState> {
  const mechanic = await mechanicForUser(deps.db, userId);
  await forceOffline(deps, mechanic.id, 'MANUAL');
  return state(null);
}

export async function forceOffline(
  deps: PresenceDeps,
  mechanicId: string,
  reason: 'MANUAL' | 'ADMIN' | 'SUSPENDED',
): Promise<void> {
  await deps.redis
    .del(presenceKey(mechanicId))
    .catch((err: unknown) => deps.logger.warn({ err }, 'presence delete failed'));
  await closeSession(deps.db, mechanicId, reason);
}

/**
 * Accepts a location update or heartbeat. Throttled server-side regardless of what the client
 * sends; plausibility flags go to admin review. Phase 4 adds trail sampling during bookings.
 */
export async function ingestLocation(
  deps: PresenceDeps,
  userId: string,
  fix: LocationFix,
  options: {
    minIntervalMs?: number;
    /** Called with the active booking when an accepted fix should be shared with the customer. */
    onShared?: (bookingId: string, fix: LocationFix, at: number) => void;
  } = {},
): Promise<LocationAck> {
  const now = deps.now?.() ?? Date.now();
  const mechanic = await mechanicForUser(deps.db, userId);
  const booking = await activeBooking(deps.db, mechanic.id);
  // Faster cadence while driving to the customer or the garage (architecture §6.2).
  const moving = booking?.status === 'EN_ROUTE' || booking?.status === 'IN_TRANSIT_TO_GARAGE';
  const minIntervalMs =
    options.minIntervalMs ?? (moving ? MIN_INTERVAL_EN_ROUTE_MS : MIN_INTERVAL_IDLE_MS);
  const previous = await readPresence(deps, mechanic.id);

  if (previous === null)
    return { accepted: false, reason: 'NOT_ONLINE', presence: state(null, minIntervalMs) };
  if (previous !== 'unavailable' && now - previous.serverTs < minIntervalMs) {
    return { accepted: false, reason: 'THROTTLED', presence: state(previous, minIntervalMs) };
  }

  const domainFix = toDomainFix(fix);
  const prevFix =
    previous === 'unavailable'
      ? undefined
      : {
          lat: previous.lat,
          lng: previous.lng,
          accuracyM: previous.acc,
          recordedAt: previous.deviceTs,
        };
  const check = checkPlausibility(domainFix, {
    serverNow: now,
    previous: prevFix,
    region: SONIPAT_SERVICE_REGION,
  });
  await recordFlags(deps.db, mechanic.id, check.flags, domainFix, check.speedMps);
  if (!check.accept) {
    return {
      accepted: false,
      reason: 'IMPLAUSIBLE',
      presence: state(previous === 'unavailable' ? null : previous, minIntervalMs),
    };
  }

  const pgSyncedAt = previous === 'unavailable' ? 0 : previous.pgSyncedAt;
  const needsSync =
    check.dispatchable &&
    (now - pgSyncedAt >= PG_SYNC_INTERVAL_MS ||
      (previous !== 'unavailable' && !previous.dispatchable));
  if (needsSync) await syncPostgres(deps.db, mechanic.id, domainFix);

  let trail = previous === 'unavailable' ? undefined : previous.trail;
  if (booking) {
    const due =
      !trail ||
      now - trail.ts >= TRAIL_MIN_INTERVAL_MS ||
      haversineM(trail, fix) >= TRAIL_MIN_DISTANCE_M;
    if (due) {
      await deps.db.insert(schema.mechanicLocations).values({
        mechanicId: mechanic.id,
        bookingId: booking.id,
        location: { lat: fix.lat, lng: fix.lng },
        accuracyM: Math.round(fix.accuracyM),
        speedMps: fix.speedMps ?? null,
        heading: fix.heading ?? null,
        recordedAt: new Date(fix.recordedAt),
      });
      trail = { lat: fix.lat, lng: fix.lng, ts: now };
    }
  }

  const value: PresenceValue = {
    lat: fix.lat,
    lng: fix.lng,
    acc: fix.accuracyM,
    deviceTs: fix.recordedAt,
    serverTs: now,
    pgSyncedAt: needsSync ? now : pgSyncedAt,
    dispatchable: check.dispatchable,
    trail,
  };
  await writePresence(deps, mechanic.id, value);
  if (booking) options.onShared?.(booking.id, fix, now);
  return { accepted: true, reason: 'OK', presence: state(value, minIntervalMs) };
}

export async function getPresence(deps: PresenceDeps, userId: string): Promise<PresenceState> {
  const mechanic = await mechanicForUser(deps.db, userId);
  const value = await readPresence(deps, mechanic.id);
  return state(value === 'unavailable' ? null : value);
}

/** Latest positions of online mechanics (Redis) for the admin live map. */
export async function listOnlineMechanics(deps: PresenceDeps): Promise<LiveMechanic[]> {
  const open = await deps.db
    .select({
      mechanicId: schema.mechanicPresenceSessions.mechanicId,
      displayName: schema.mechanicProfiles.displayName,
      isFlagged: schema.mechanicProfiles.isFlagged,
      isSimulated: schema.mechanicProfiles.isSimulated,
    })
    .from(schema.mechanicPresenceSessions)
    .innerJoin(
      schema.mechanicProfiles,
      eq(schema.mechanicProfiles.id, schema.mechanicPresenceSessions.mechanicId),
    )
    .where(isNull(schema.mechanicPresenceSessions.offlineAt));
  if (open.length === 0) return [];
  const raw = await deps.redis
    .mget(open.map((o) => presenceKey(o.mechanicId)))
    .catch(() => open.map(() => null));
  return open.flatMap((o, i) => {
    const value = raw[i] ? (JSON.parse(raw[i]) as PresenceValue) : null;
    return value
      ? [
          {
            ...o,
            lat: value.lat,
            lng: value.lng,
            accuracyM: value.acc,
            lastFixAt: new Date(value.serverTs).toISOString(),
          },
        ]
      : [];
  });
}

/** Closes Postgres sessions whose Redis presence expired (app closed, phone died, network lost). */
export async function sweepStalePresence(deps: PresenceDeps): Promise<number> {
  const open = await deps.db
    .select({ mechanicId: schema.mechanicPresenceSessions.mechanicId })
    .from(schema.mechanicPresenceSessions)
    .where(isNull(schema.mechanicPresenceSessions.offlineAt));
  if (open.length === 0) return 0;
  let exists: number[];
  try {
    const pipeline = deps.redis.pipeline();
    open.forEach((o) => pipeline.exists(presenceKey(o.mechanicId)));
    exists = ((await pipeline.exec()) ?? []).map(([, n]) => Number(n));
  } catch {
    return 0; // Without Redis we can't tell who is online; try again next sweep.
  }
  let closed = 0;
  for (const [i, o] of open.entries()) {
    if (exists[i] === 0) {
      await closeSession(deps.db, o.mechanicId, 'TTL_EXPIRED');
      closed += 1;
    }
  }
  return closed;
}

/** Deletes trail points older than the retention period (DPDP; architecture §6.7). */
export async function deleteOldLocations(db: Database, retentionDays: number): Promise<number> {
  const deleted = await db
    .delete(schema.mechanicLocations)
    .where(
      sql`${schema.mechanicLocations.receivedAt} < now() - make_interval(days => ${retentionDays})`,
    )
    .returning({ id: schema.mechanicLocations.id });
  return deleted.length;
}
