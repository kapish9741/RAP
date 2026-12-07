import { haversineM, inBox, type BoundingBox, type Point } from './distance.js';

export interface LocationFix extends Point {
  accuracyM: number;
  /** Device timestamp (ms since epoch). */
  recordedAt: number;
}

export type PlausibilityFlag = 'TELEPORT' | 'LOW_ACCURACY' | 'OUT_OF_REGION' | 'CLOCK_SKEW';

export interface PlausibilityResult {
  /** Store and use the fix. */
  accept: boolean;
  /** Fix is good enough to make the mechanic dispatchable. */
  dispatchable: boolean;
  flags: PlausibilityFlag[];
  /** Implied speed from the previous fix, when there is one. */
  speedMps?: number | undefined;
}

export const PLAUSIBILITY = {
  maxAccuracyForDispatchM: 100,
  maxAccuracyStoredM: 500,
  maxSpeedMps: 150_000 / 3600, // 150 km/h
  maxClockAheadMs: 10_000,
  maxClockBehindMs: 120_000,
} as const;

/**
 * Heuristic checks on a GPS fix (architecture §6.3). Browsers cannot detect mocked GPS, so
 * these catch obvious nonsense only, and the flags go to admin review rather than auto-bans.
 */
export function checkPlausibility(
  fix: LocationFix,
  context: { serverNow: number; previous?: LocationFix | undefined; region: BoundingBox },
): PlausibilityResult {
  const flags: PlausibilityFlag[] = [];

  const skew = fix.recordedAt - context.serverNow;
  if (skew > PLAUSIBILITY.maxClockAheadMs || -skew > PLAUSIBILITY.maxClockBehindMs) {
    return { accept: false, dispatchable: false, flags: ['CLOCK_SKEW'] };
  }
  if (context.previous && fix.recordedAt <= context.previous.recordedAt) {
    // Out-of-order delivery after a reconnect: ignore quietly, it's not suspicious.
    return { accept: false, dispatchable: false, flags: [] };
  }
  if (fix.accuracyM > PLAUSIBILITY.maxAccuracyStoredM) {
    return { accept: false, dispatchable: false, flags: ['LOW_ACCURACY'] };
  }
  if (!inBox(fix, context.region)) {
    return { accept: false, dispatchable: false, flags: ['OUT_OF_REGION'] };
  }

  let speedMps: number | undefined;
  if (context.previous) {
    const seconds = (fix.recordedAt - context.previous.recordedAt) / 1000;
    const metres = haversineM(context.previous, fix);
    // Ignore jitter smaller than the combined accuracy before judging speed.
    const meaningful = Math.max(0, metres - fix.accuracyM - context.previous.accuracyM);
    speedMps = meaningful / Math.max(seconds, 1);
    if (speedMps > PLAUSIBILITY.maxSpeedMps) {
      return { accept: false, dispatchable: false, flags: ['TELEPORT'], speedMps };
    }
  }

  const dispatchable = fix.accuracyM <= PLAUSIBILITY.maxAccuracyForDispatchM;
  if (!dispatchable) flags.push('LOW_ACCURACY');
  return { accept: true, dispatchable, flags, speedMps };
}
