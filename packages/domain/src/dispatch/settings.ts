/** Dispatch parameters (architecture §7.1). Stored in platform_settings; these are the defaults. */
export interface DispatchSettings {
  radiiM: number[];
  batchSize: number;
  offerTtlS: number;
  batchesPerRadius: number;
  freshnessS: number;
  routedCandidates: number;
  maxSearchS: number;
  maxRedispatchAttempts: number;
}

export const DEFAULT_DISPATCH_SETTINGS: DispatchSettings = {
  radiiM: [2000, 5000, 10000, 20000],
  batchSize: 3,
  offerTtlS: 30,
  batchesPerRadius: 2,
  freshnessS: 120,
  routedCandidates: 5,
  maxSearchS: 300,
  maxRedispatchAttempts: 2,
};

/**
 * Which radius the next round should search: stay while this radius still has batches left,
 * otherwise widen. Returns null when every radius is exhausted.
 */
export function nextRadiusIndex(
  currentIndex: number,
  batchesUsedAtRadius: number,
  settings: DispatchSettings,
): number | null {
  if (batchesUsedAtRadius < settings.batchesPerRadius) return currentIndex;
  const next = currentIndex + 1;
  return next < settings.radiiM.length ? next : null;
}
