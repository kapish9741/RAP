export interface PricingRule {
  id: string;
  baseFeePaise: number;
  visitFeePaise: number;
  perKmPaise: number;
  includedKm: number;
  nightSurchargeBps: number;
  nightStartLocal: string;
  nightEndLocal: string;
  cancellationFeePaise: number;
  cancellationGraceS: number;
  commissionBps: number;
}

export type PriceLineCode = 'BASE' | 'NIGHT_SURCHARGE' | 'TOWING_DISTANCE';

export interface PriceLine {
  code: PriceLineCode;
  amountPaise: number;
  /** For TOWING_DISTANCE: chargeable kilometres. */
  quantity?: number;
}

export interface PriceEstimate {
  pricingRuleId: string;
  lines: PriceLine[];
  totalPaise: number;
  isNight: boolean;
  /** Charged instead of the base fee if a quote is rejected after arrival. */
  visitFeePaise: number;
  cancellationFeePaise: number;
  cancellationGraceS: number;
  /** For towing: the estimate assumes this road distance; the final price uses the actual route. */
  towingKm?: number;
  distanceSource?: 'ROUTED' | 'APPROX';
}

/** IST has no daylight saving, so a fixed +05:30 offset is exact. */
const IST_OFFSET_MIN = 330;

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function istMinutesOfDay(at: Date): number {
  return (at.getUTCHours() * 60 + at.getUTCMinutes() + IST_OFFSET_MIN) % 1440;
}

/** Whether `at` falls in the night window (which may wrap midnight, e.g. 22:00–06:00). */
export function isNight(at: Date, startLocal: string, endLocal: string): boolean {
  const now = istMinutesOfDay(at);
  const start = toMinutes(startLocal);
  const end = toMinutes(endLocal);
  return start <= end ? now >= start && now < end : now >= start || now < end;
}

/** Percent in basis points of an amount, rounded half-up once per line (ADR-0018). */
export function bps(amountPaise: number, basisPoints: number): number {
  return Math.round((amountPaise * basisPoints) / 10_000);
}

/**
 * The breakdown shown before the customer confirms (architecture §9). Quotes add lines later;
 * the final amount is computed at completion.
 */
export function estimatePrice(
  rule: PricingRule,
  input: {
    at: Date;
    towingKm?: number | undefined;
    distanceSource?: 'ROUTED' | 'APPROX' | undefined;
  },
): PriceEstimate {
  const lines: PriceLine[] = [{ code: 'BASE', amountPaise: rule.baseFeePaise }];
  const night =
    rule.nightSurchargeBps > 0 && isNight(input.at, rule.nightStartLocal, rule.nightEndLocal);
  if (night)
    lines.push({
      code: 'NIGHT_SURCHARGE',
      amountPaise: bps(rule.baseFeePaise, rule.nightSurchargeBps),
    });

  let towingKm: number | undefined;
  if (input.towingKm !== undefined) {
    towingKm = Math.ceil(input.towingKm * 10) / 10;
    const chargeable = Math.max(0, Math.ceil(towingKm - rule.includedKm));
    if (chargeable > 0)
      lines.push({
        code: 'TOWING_DISTANCE',
        amountPaise: chargeable * rule.perKmPaise,
        quantity: chargeable,
      });
  }

  return {
    pricingRuleId: rule.id,
    lines,
    totalPaise: lines.reduce((sum, l) => sum + l.amountPaise, 0),
    isNight: night,
    visitFeePaise: rule.visitFeePaise,
    cancellationFeePaise: rule.cancellationFeePaise,
    cancellationGraceS: rule.cancellationGraceS,
    ...(towingKm !== undefined
      ? { towingKm, distanceSource: input.distanceSource ?? 'APPROX' }
      : {}),
  };
}

/** What the mechanic keeps from an amount after platform commission (0% in the pilot). */
export function mechanicEarnings(amountPaise: number, commissionBps: number): number {
  return amountPaise - bps(amountPaise, commissionBps);
}
