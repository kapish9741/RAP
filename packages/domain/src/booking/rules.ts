import { haversineM, type Point } from '../geo/distance.js';
import type { BookingStatus } from '../dispatch/machines.js';

export const PIN_MAX_ATTEMPTS = 5;
export const ARRIVAL_RADIUS_M = 300;
export const ARRIVAL_MAX_ACCURACY_M = 100;
export const UNREACHABLE_WAIT_MS = 10 * 60_000;

/** Statuses in which the mechanic's location is shared live with the customer. */
export const LOCATION_SHARING_STATUSES: readonly BookingStatus[] = [
  'ASSIGNED',
  'EN_ROUTE',
  'ARRIVED',
  'IN_SERVICE',
  'VEHICLE_LOADED',
  'IN_TRANSIT_TO_GARAGE',
  'DELIVERED',
];

/** 4 digits from a uniform random 0–9999 (the caller supplies crypto randomness). */
export function formatPin(random: number): string {
  if (!Number.isInteger(random) || random < 0 || random > 9999)
    throw new Error('random must be 0–9999');
  return String(random).padStart(4, '0');
}

export type PinCheck =
  | { ok: true }
  | { ok: false; reason: 'LOCKED' }
  | { ok: false; reason: 'WRONG'; attemptsLeft: number; nowLocked: boolean };

/**
 * The customer reads the PIN to the mechanic, who enters it to start service (architecture §4.3).
 * Five wrong attempts lock the PIN; admin is alerted and must intervene.
 */
export function checkPin(
  input: string,
  booking: { startPin: string; pinAttempts: number; pinLocked: boolean },
): PinCheck {
  if (booking.pinLocked || booking.pinAttempts >= PIN_MAX_ATTEMPTS)
    return { ok: false, reason: 'LOCKED' };
  if (input === booking.startPin) return { ok: true };
  const used = booking.pinAttempts + 1;
  return {
    ok: false,
    reason: 'WRONG',
    attemptsLeft: PIN_MAX_ATTEMPTS - used,
    nowLocked: used >= PIN_MAX_ATTEMPTS,
  };
}

/**
 * Soft guard for ARRIVED/DELIVERED: within 300 m of the target with a decent fix is verified.
 * Otherwise it's still allowed but marked geo_unverified for admin visibility, because GPS in
 * dense streets is unreliable and blocking a real arrival would hurt the customer.
 */
export function arrivalCheck(
  fix: (Point & { accuracyM: number }) | null,
  target: Point,
): { distanceM: number | null; geoUnverified: boolean } {
  if (!fix) return { distanceM: null, geoUnverified: true };
  const distanceM = Math.round(haversineM(fix, target));
  const verified = fix.accuracyM <= ARRIVAL_MAX_ACCURACY_M && distanceM <= ARRIVAL_RADIUS_M;
  return { distanceM, geoUnverified: !verified };
}

export function canMarkUnreachable(arrivedAt: Date | null, now: Date): boolean {
  return arrivedAt !== null && now.getTime() - arrivedAt.getTime() >= UNREACHABLE_WAIT_MS;
}

/**
 * A customer cancelling after the grace period, once the mechanic is on the way, owes the
 * cancellation fee. In the cash pilot it is recorded, not enforced (architecture §9).
 */
export function customerCancellationFee(
  booking: { status: BookingStatus; assignedAt: Date },
  rule: { cancellationFeePaise: number; cancellationGraceS: number },
  now: Date,
): number {
  const pastGrace = now.getTime() - booking.assignedAt.getTime() > rule.cancellationGraceS * 1000;
  const mechanicMoving = booking.status === 'EN_ROUTE' || booking.status === 'ARRIVED';
  return pastGrace && mechanicMoving ? rule.cancellationFeePaise : 0;
}
