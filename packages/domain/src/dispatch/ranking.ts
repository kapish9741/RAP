export interface RankingInput {
  mechanicId: string;
  distanceM: number;
  etaS: number;
  etaSource: 'ROUTED' | 'APPROX';
  ratingAvg: number;
  ratingCount: number;
  /** Offers accepted / offers received over the last 30 days; null when no history yet. */
  acceptanceRate: number | null;
  assignmentsLast24h: number;
  isFlagged: boolean;
}

export interface RankingWeights {
  eta: number;
  rating: number;
  acceptance: number;
  fairness: number;
}

export const DEFAULT_WEIGHTS: RankingWeights = {
  eta: 0.55,
  rating: 0.15,
  acceptance: 0.15,
  fairness: 0.15,
};

/** Bayesian rating: new mechanics start near 4.5 instead of 0 or 5 (prior worth 5 reviews). */
export function bayesianRating(avg: number, count: number, prior = 4.5, priorWeight = 5): number {
  return (prior * priorWeight + avg * count) / (priorWeight + count);
}

/** Lower is better. Pure and deterministic so dispatch decisions are testable and explainable. */
export function scoreCandidate(c: RankingInput, w: RankingWeights = DEFAULT_WEIGHTS): number {
  const etaPenalty = c.etaSource === 'APPROX' ? 1.1 : 1;
  const etaNorm = Math.min((c.etaS * etaPenalty) / 1800, 1);
  const rating = 1 - bayesianRating(c.ratingAvg, c.ratingCount) / 5;
  const acceptance = 1 - (c.acceptanceRate ?? 0.8);
  const fairness = Math.min(c.assignmentsLast24h / 5, 1);
  const flagged = c.isFlagged ? 0.2 : 0;
  return (
    w.eta * etaNorm +
    w.rating * rating +
    w.acceptance * acceptance +
    w.fairness * fairness +
    flagged
  );
}

export function rankCandidates<T extends RankingInput>(
  candidates: T[],
  w: RankingWeights = DEFAULT_WEIGHTS,
): Array<T & { score: number }> {
  return candidates
    .map((c) => ({ ...c, score: Number(scoreCandidate(c, w).toFixed(6)) }))
    .sort(
      (a, b) =>
        a.score - b.score || a.distanceM - b.distanceM || a.mechanicId.localeCompare(b.mechanicId),
    );
}
