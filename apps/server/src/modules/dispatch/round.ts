import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

import type { PriceEstimate } from '@roadside/contracts';
import {
  mechanicEarnings,
  nextRadiusIndex,
  rankCandidates,
  type RankingInput,
} from '@roadside/domain';
import { and, eq, max, schema, sql, type Database } from '@roadside/database';
import { findCandidates, type Candidate, type RoutingProvider } from '@roadside/geospatial';

import type { JobQueue } from '../../infra/jobs.js';
import type { RealtimePublisher } from '../../infra/publisher.js';
import { rooms } from '../../infra/publisher.js';
import { enqueuePush } from '../push/push.js';
import { loadDispatchSettings } from '../settings/settings.js';
import { SYSTEM, recordRequestEvent } from '../shared/events.js';

export interface DispatchDeps {
  db: Database;
  redis: Redis;
  routing: RoutingProvider;
  jobs: Pick<JobQueue, 'enqueue'>;
  publisher: RealtimePublisher;
  logger: Logger;
  /** Simulated mechanics may serve requests everywhere except production (architecture §13). */
  allowSimulated: boolean;
  /** For links in customer emails. */
  customerAppUrl: string;
}

export interface RoundJob {
  requestId: string;
  attempt: number;
  /** The round this job follows; stale jobs (another job already progressed) are ignored. */
  afterRound: number;
}

/** Mechanics who already have an active booking or a pending offer anywhere are not offered. */
const notBusy = [
  sql`NOT EXISTS (SELECT 1 FROM bookings b WHERE b.mechanic_id = mp.id AND b.status IN ('ASSIGNED','EN_ROUTE','ARRIVED','IN_SERVICE','VEHICLE_LOADED','IN_TRANSIT_TO_GARAGE','DELIVERED'))`,
  sql`NOT EXISTS (SELECT 1 FROM dispatch_offers o WHERE o.mechanic_id = mp.id AND o.status = 'PENDING' AND o.expires_at > now())`,
];

async function onlineMechanicIds(
  deps: DispatchDeps,
  candidates: Candidate[],
): Promise<Set<string> | null> {
  if (candidates.length === 0) return new Set();
  try {
    const values = await deps.redis.mget(candidates.map((c) => `p:${c.mechanicId}`));
    const online = new Set<string>();
    values.forEach((raw, i) => {
      if (raw && (JSON.parse(raw) as { dispatchable?: boolean }).dispatchable)
        online.add(candidates[i]!.mechanicId);
    });
    return online;
  } catch (err) {
    // Redis down: fall back to Postgres freshness (architecture §13.2).
    deps.logger.warn({ err }, 'presence unavailable; dispatching on Postgres positions');
    return null;
  }
}

async function mechanicStats(db: Database, ids: string[]) {
  if (ids.length === 0)
    return new Map<string, { acceptanceRate: number | null; assignmentsLast24h: number }>();
  const idList = sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const rows = await db.execute<{
    mechanic_id: string;
    received: number;
    accepted: number;
    recent: number;
  }>(sql`
    SELECT m.id AS mechanic_id,
      (SELECT count(*)::int FROM dispatch_offers o WHERE o.mechanic_id = m.id AND o.offered_at > now() - interval '30 days' AND o.status <> 'PENDING') AS received,
      (SELECT count(*)::int FROM dispatch_offers o WHERE o.mechanic_id = m.id AND o.offered_at > now() - interval '30 days' AND o.status = 'ACCEPTED') AS accepted,
      (SELECT count(*)::int FROM bookings b WHERE b.mechanic_id = m.id AND b.assigned_at > now() - interval '24 hours') AS recent
    FROM mechanic_profiles m WHERE m.id IN (${idList})`);
  return new Map(
    rows.rows.map((r) => [
      r.mechanic_id,
      {
        acceptanceRate: r.received > 0 ? r.accepted / r.received : null,
        assignmentsLast24h: r.recent,
      },
    ]),
  );
}

/**
 * One dispatch round (architecture §7.2). Runs inside a transaction holding the request row lock,
 * so concurrent rounds, accepts and cancellations serialise on the request. Socket emits happen
 * after commit and are best effort; mechanics also poll and get Web Push (Phase 5).
 */
export async function runDispatchRound(deps: DispatchDeps, job: RoundJob): Promise<void> {
  const notify: Array<{ mechanicUserId: string; offerId: string }> = [];
  let customerUserId: string | null = null;
  let exhausted = false;

  await deps.db.transaction(async (tx) => {
    const [req] = await tx
      .select()
      .from(schema.serviceRequests)
      .where(eq(schema.serviceRequests.id, job.requestId))
      .for('update');
    if (
      !req ||
      req.dispatchAttempt !== job.attempt ||
      (req.status !== 'CREATED' && req.status !== 'SEARCHING')
    )
      return;
    customerUserId = req.customerUserId;

    const [latestRow] = await tx
      .select({ latest: max(schema.dispatchRounds.roundNo) })
      .from(schema.dispatchRounds)
      .where(
        and(
          eq(schema.dispatchRounds.serviceRequestId, req.id),
          eq(schema.dispatchRounds.dispatchAttempt, req.dispatchAttempt),
        ),
      );
    const latest = latestRow?.latest ?? 0;
    if (latest !== job.afterRound) return; // stale: another job already ran the next round

    await tx
      .update(schema.dispatchOffers)
      .set({ status: 'EXPIRED' })
      .where(
        and(
          eq(schema.dispatchOffers.serviceRequestId, req.id),
          eq(schema.dispatchOffers.status, 'PENDING'),
          sql`${schema.dispatchOffers.expiresAt} <= now()`,
        ),
      );
    const [live] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.dispatchOffers)
      .where(
        and(
          eq(schema.dispatchOffers.serviceRequestId, req.id),
          eq(schema.dispatchOffers.status, 'PENDING'),
        ),
      );
    if ((live?.n ?? 0) > 0) return; // offers still running; their expiry job will continue

    if (req.status === 'CREATED') {
      await tx
        .update(schema.serviceRequests)
        .set({ status: 'SEARCHING', searchStartedAt: sql`now()` })
        .where(eq(schema.serviceRequests.id, req.id));
      await recordRequestEvent(tx, {
        requestId: req.id,
        from: 'CREATED',
        to: 'SEARCHING',
        principal: SYSTEM,
      });
    }

    const settings = await loadDispatchSettings(tx);
    const exhaust = async (outcome: string) => {
      exhausted = true;
      await tx
        .update(schema.serviceRequests)
        .set({ status: 'NO_MECHANIC_FOUND', isActive: false, closedAt: sql`now()` })
        .where(eq(schema.serviceRequests.id, req.id));
      await recordRequestEvent(tx, {
        requestId: req.id,
        from: 'SEARCHING',
        to: 'NO_MECHANIC_FOUND',
        principal: SYSTEM,
        reason: outcome,
      });
      await tx.insert(schema.dispatchRounds).values({
        serviceRequestId: req.id,
        dispatchAttempt: req.dispatchAttempt,
        roundNo: latest + 1,
        radiusM: req.currentRadiusM ?? settings.radiiM[0]!,
        candidatesFound: 0,
        offersMade: 0,
        outcome,
      });
    };

    const startedAt = req.searchStartedAt?.getTime() ?? Date.now();
    if (Date.now() - startedAt > settings.maxSearchS * 1000) return exhaust('TIMEOUT');

    // Radius progression: stay while this radius has batches left, then widen.
    const rounds = await tx
      .select()
      .from(schema.dispatchRounds)
      .where(
        and(
          eq(schema.dispatchRounds.serviceRequestId, req.id),
          eq(schema.dispatchRounds.dispatchAttempt, req.dispatchAttempt),
        ),
      );
    const lastRadius = rounds.find((r) => r.roundNo === latest)?.radiusM;
    let index: number | null = lastRadius ? Math.max(0, settings.radiiM.indexOf(lastRadius)) : 0;
    const usedAtRadius = lastRadius
      ? rounds.filter((r) => r.radiusM === lastRadius && r.offersMade > 0).length
      : 0;
    index = nextRadiusIndex(index, usedAtRadius, settings);

    // Mechanics who cancelled this request before are never offered it again.
    const cancelled = await tx
      .select({ mechanicId: schema.bookings.mechanicId })
      .from(schema.bookings)
      .where(
        and(
          eq(schema.bookings.serviceRequestId, req.id),
          eq(schema.bookings.status, 'CANCELLED_BY_MECHANIC'),
        ),
      );
    const required = await Promise.all([
      tx
        .select({ code: schema.skills.code })
        .from(schema.categoryRequiredSkills)
        .innerJoin(schema.skills, eq(schema.skills.id, schema.categoryRequiredSkills.skillId))
        .where(eq(schema.categoryRequiredSkills.categoryId, req.categoryId)),
      tx
        .select({ code: schema.equipment.code })
        .from(schema.categoryRequiredEquipment)
        .innerJoin(
          schema.equipment,
          eq(schema.equipment.id, schema.categoryRequiredEquipment.equipmentId),
        )
        .where(eq(schema.categoryRequiredEquipment.categoryId, req.categoryId)),
    ]);
    const notOfferedThisAttempt = sql`NOT EXISTS (SELECT 1 FROM dispatch_offers o WHERE o.service_request_id = ${req.id} AND o.dispatch_attempt = ${req.dispatchAttempt} AND o.mechanic_id = mp.id)`;

    let candidates: Candidate[] = [];
    while (index !== null) {
      const found = await findCandidates(tx, {
        point: req.pickupLocation,
        radiusM: settings.radiiM[index]!,
        vehicleType: req.vehicleType,
        requiredSkillCodes: required[0].map((s) => s.code),
        requiredEquipmentCodes: required[1].map((e) => e.code),
        freshnessSeconds: settings.freshnessS,
        excludeMechanicIds: cancelled.map((c) => c.mechanicId),
        includeSimulated: deps.allowSimulated,
        limit: 20,
        extraConditions: [...notBusy, notOfferedThisAttempt],
      });
      const online = await onlineMechanicIds(deps, found);
      candidates = online ? found.filter((c) => online.has(c.mechanicId)) : found;
      if (candidates.length > 0) break;
      index = index + 1 < settings.radiiM.length ? index + 1 : null;
    }
    if (index === null || candidates.length === 0) return exhaust('NO_CANDIDATES');
    const radiusM = settings.radiiM[index]!;

    const top = candidates.slice(0, settings.routedCandidates);
    const etas = await deps.routing.etas(
      top.map((c) => ({ lat: c.lat, lng: c.lng })),
      req.pickupLocation,
    );
    const approx = await import('@roadside/geospatial').then((g) =>
      g.approximateRouting.etas(
        candidates.map((c) => ({ lat: c.lat, lng: c.lng })),
        req.pickupLocation,
      ),
    );
    const stats = await mechanicStats(
      tx,
      candidates.map((c) => c.mechanicId),
    );
    const inputs: Array<RankingInput & { candidate: Candidate }> = candidates.map((c, i) => {
      const eta = i < top.length ? etas[i]! : approx[i]!;
      const s = stats.get(c.mechanicId);
      return {
        candidate: c,
        mechanicId: c.mechanicId,
        distanceM: Math.round(c.distanceM),
        etaS: eta.durationS,
        etaSource: eta.source,
        ratingAvg: c.ratingAvg,
        ratingCount: c.ratingCount,
        acceptanceRate: s?.acceptanceRate ?? null,
        assignmentsLast24h: s?.assignmentsLast24h ?? 0,
        isFlagged: c.isFlagged,
      };
    });
    const batch = rankCandidates(inputs).slice(0, settings.batchSize);

    const [rule] = await tx
      .select()
      .from(schema.pricingRules)
      .where(eq(schema.pricingRules.id, req.pricingRuleId));
    const estimate = req.priceEstimate as PriceEstimate;
    const earnings = mechanicEarnings(estimate.totalPaise, rule?.commissionBps ?? 0);

    const [round] = await tx
      .insert(schema.dispatchRounds)
      .values({
        serviceRequestId: req.id,
        dispatchAttempt: req.dispatchAttempt,
        roundNo: latest + 1,
        radiusM,
        candidatesFound: candidates.length,
        offersMade: 0,
        outcome: 'OFFERED',
      })
      .returning();

    const expiresAt = sql`now() + make_interval(secs => ${settings.offerTtlS})`;
    for (const [rank, b] of batch.entries()) {
      // ON CONFLICT: the mechanic may have received another offer since the search ran.
      const [offer] = await tx
        .insert(schema.dispatchOffers)
        .values({
          serviceRequestId: req.id,
          dispatchRoundId: round!.id,
          mechanicId: b.mechanicId,
          dispatchAttempt: req.dispatchAttempt,
          rank: rank + 1,
          score: b.score,
          distanceM: b.distanceM,
          etaS: b.etaS,
          etaSource: b.etaSource,
          estEarningsPaise: earnings,
          expiresAt,
        })
        .onConflictDoNothing()
        .returning({ id: schema.dispatchOffers.id });
      if (offer) {
        notify.push({ mechanicUserId: b.candidate.userId, offerId: offer.id });
        // Reaches the mechanic even with the app in the background (ADR-0008).
        await enqueuePush(deps.jobs, tx, {
          target: { userId: b.candidate.userId },
          kind: 'OFFER_NEW',
          url: '/',
          topic: `offer-${req.id.slice(-12)}`,
          dedupeKey: `offer:${offer.id}`,
        });
      }
    }
    await tx
      .update(schema.dispatchRounds)
      .set({ offersMade: notify.length })
      .where(eq(schema.dispatchRounds.id, round!.id));
    await tx
      .update(schema.serviceRequests)
      .set({ currentRadiusM: radiusM })
      .where(eq(schema.serviceRequests.id, req.id));

    // Next round when these offers expire (+2 s grace), or right away if every insert raced.
    await deps.jobs.enqueue(
      'dispatch.round',
      { requestId: req.id, attempt: req.dispatchAttempt, afterRound: latest + 1 },
      { tx, startAfterSeconds: notify.length > 0 ? settings.offerTtlS + 2 : 1 },
    );
  });

  for (const n of notify)
    deps.publisher.toRoom(rooms.user(n.mechanicUserId), 'offer:new', { offerId: n.offerId });
  if (exhausted) {
    if (customerUserId)
      deps.publisher.toRoom(rooms.user(customerUserId), 'request:status', {
        requestId: job.requestId,
        status: 'NO_MECHANIC_FOUND',
      });
    deps.publisher.toRoom(rooms.admin, 'admin:alert', {
      kind: 'NO_MECHANIC_FOUND',
      requestId: job.requestId,
    });
  }
}

/** Kicks the next round immediately, e.g. when every mechanic in a batch has rejected. */
export async function triggerNextRound(
  deps: Pick<DispatchDeps, 'jobs' | 'db'>,
  tx: Database,
  requestId: string,
  attempt: number,
) {
  const [latestRow] = await tx
    .select({ latest: max(schema.dispatchRounds.roundNo) })
    .from(schema.dispatchRounds)
    .where(
      and(
        eq(schema.dispatchRounds.serviceRequestId, requestId),
        eq(schema.dispatchRounds.dispatchAttempt, attempt),
      ),
    );
  await deps.jobs.enqueue(
    'dispatch.round',
    { requestId, attempt, afterRound: latestRow?.latest ?? 0 },
    { tx },
  );
}
