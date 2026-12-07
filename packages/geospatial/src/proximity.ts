import { sql, type Database, type SQL } from '@roadside/database';
import type { Point } from '@roadside/domain';

export interface CandidateQuery {
  point: Point;
  radiusM: number;
  vehicleType: 'BIKE' | 'CAR';
  requiredSkillCodes: readonly string[];
  requiredEquipmentCodes: readonly string[];
  /** Mechanic positions older than this are ignored (architecture §8: 2 minutes). */
  freshnessSeconds: number;
  excludeMechanicIds?: readonly string[];
  includeSimulated: boolean;
  limit: number;
  /** Extra SQL conditions on `mp` (Phase 4 adds active-booking and pending-offer exclusions). */
  extraConditions?: readonly SQL[];
}

export interface Candidate {
  mechanicId: string;
  userId: string;
  distanceM: number;
  lat: number;
  lng: number;
  ratingAvg: number;
  ratingCount: number;
  lastAssignedAt: Date | null;
  isFlagged: boolean;
}

/**
 * Eligible mechanics near a point, nearest first (PostGIS KNN on the partial GiST index).
 * Filters: approved, fresh location, within search radius, customer inside the mechanic's own
 * service radius (from their base, else current position), vehicle type, every required skill
 * and equipment item.
 */
export async function findCandidates(db: Database, q: CandidateQuery): Promise<Candidate[]> {
  const point = sql`ST_SetSRID(ST_MakePoint(${q.point.lng}, ${q.point.lat}), 4326)::geography`;
  const exclude = q.excludeMechanicIds?.length
    ? sql`AND mp.id NOT IN (${sql.join(
        q.excludeMechanicIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})`
    : sql``;
  const extra = q.extraConditions?.length
    ? sql`AND ${sql.join([...q.extraConditions], sql` AND `)}`
    : sql``;
  const skills = q.requiredSkillCodes.length
    ? sql`AND NOT EXISTS (
        SELECT 1 FROM skills s WHERE s.code IN (${sql.join(
          q.requiredSkillCodes.map((c) => sql`${c}`),
          sql`, `,
        )})
          AND NOT EXISTS (SELECT 1 FROM mechanic_skills ms WHERE ms.mechanic_id = mp.id AND ms.skill_id = s.id))
      AND (SELECT count(*) FROM skills s WHERE s.code IN (${sql.join(
        q.requiredSkillCodes.map((c) => sql`${c}`),
        sql`, `,
      )})) = ${q.requiredSkillCodes.length}`
    : sql``;
  const equipment = q.requiredEquipmentCodes.length
    ? sql`AND NOT EXISTS (
        SELECT 1 FROM equipment e WHERE e.code IN (${sql.join(
          q.requiredEquipmentCodes.map((c) => sql`${c}`),
          sql`, `,
        )})
          AND NOT EXISTS (SELECT 1 FROM mechanic_equipment me WHERE me.mechanic_id = mp.id AND me.equipment_id = e.id))
      AND (SELECT count(*) FROM equipment e WHERE e.code IN (${sql.join(
        q.requiredEquipmentCodes.map((c) => sql`${c}`),
        sql`, `,
      )})) = ${q.requiredEquipmentCodes.length}`
    : sql``;

  const result = await db.execute<{
    mechanic_id: string;
    user_id: string;
    distance_m: number;
    lat: number;
    lng: number;
    rating_avg: string;
    rating_count: number;
    last_assigned_at: Date | null;
    is_flagged: boolean;
  }>(sql`
    SELECT mp.id AS mechanic_id, mp.user_id, ST_Distance(mp.last_location, ${point}) AS distance_m,
           ST_Y(mp.last_location::geometry) AS lat, ST_X(mp.last_location::geometry) AS lng,
           mp.rating_avg, mp.rating_count, mp.last_assigned_at, mp.is_flagged
    FROM mechanic_profiles mp
    WHERE mp.verification_status = 'APPROVED'
      AND mp.is_simulated = ${q.includeSimulated ? sql`mp.is_simulated` : sql`false`}
      AND mp.last_location_at > now() - make_interval(secs => ${q.freshnessSeconds})
      AND ST_DWithin(mp.last_location, ${point}, ${q.radiusM})
      AND ST_DWithin(coalesce(mp.base_location, mp.last_location), ${point}, mp.service_radius_m)
      AND EXISTS (SELECT 1 FROM mechanic_vehicle_types v WHERE v.mechanic_id = mp.id AND v.vehicle_type = ${q.vehicleType})
      ${skills}
      ${equipment}
      ${exclude}
      ${extra}
    ORDER BY mp.last_location <-> ${point}
    LIMIT ${q.limit}
  `);
  return result.rows.map((r) => ({
    mechanicId: r.mechanic_id,
    userId: r.user_id,
    distanceM: Number(r.distance_m),
    lat: Number(r.lat),
    lng: Number(r.lng),
    ratingAvg: Number(r.rating_avg),
    ratingCount: Number(r.rating_count),
    lastAssignedAt: r.last_assigned_at,
    isFlagged: r.is_flagged,
  }));
}
