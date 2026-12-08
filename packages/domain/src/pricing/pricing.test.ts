import { describe, expect, it } from 'vitest';

import {
  bps,
  estimatePrice,
  isNight,
  istMinutesOfDay,
  mechanicEarnings,
  type PricingRule,
} from './estimate.js';

const rule: PricingRule = {
  id: 'rule-1',
  baseFeePaise: 15000,
  visitFeePaise: 10000,
  perKmPaise: 4000,
  includedKm: 5,
  nightSurchargeBps: 2500,
  nightStartLocal: '22:00',
  nightEndLocal: '06:00',
  cancellationFeePaise: 5000,
  cancellationGraceS: 120,
  commissionBps: 0,
};

describe('IST night window', () => {
  it('converts UTC to IST (+05:30) exactly', () => {
    expect(istMinutesOfDay(new Date('2026-12-07T16:30:00Z'))).toBe(22 * 60); // 22:00 IST
  });

  it('handles a window that wraps midnight', () => {
    expect(isNight(new Date('2026-12-07T16:29:00Z'), '22:00', '06:00')).toBe(false); // 21:59 IST
    expect(isNight(new Date('2026-12-07T16:30:00Z'), '22:00', '06:00')).toBe(true); // 22:00 IST
    expect(isNight(new Date('2026-12-07T00:29:00Z'), '22:00', '06:00')).toBe(true); // 05:59 IST
    expect(isNight(new Date('2026-12-07T00:30:00Z'), '22:00', '06:00')).toBe(false); // 06:00 IST
  });
});

describe('estimatePrice', () => {
  const day = new Date('2026-12-07T06:30:00Z'); // 12:00 IST
  const night = new Date('2026-12-07T18:30:00Z'); // 00:00 IST

  it('is the base fee during the day', () => {
    expect(estimatePrice(rule, { at: day })).toMatchObject({
      totalPaise: 15000,
      isNight: false,
      lines: [{ code: 'BASE', amountPaise: 15000 }],
    });
  });

  it('adds a 25% night surcharge on the base fee', () => {
    const e = estimatePrice(rule, { at: night });
    expect(e.lines).toContainEqual({ code: 'NIGHT_SURCHARGE', amountPaise: 3750 });
    expect(e.totalPaise).toBe(18750);
  });

  it('charges towing per started km beyond the included distance', () => {
    const e = estimatePrice(rule, { at: day, towingKm: 7.2, distanceSource: 'ROUTED' });
    expect(e.lines).toContainEqual({ code: 'TOWING_DISTANCE', amountPaise: 12000, quantity: 3 });
    expect(e).toMatchObject({ totalPaise: 27000, towingKm: 7.2, distanceSource: 'ROUTED' });
    expect(estimatePrice(rule, { at: day, towingKm: 4 }).totalPaise).toBe(15000);
  });

  it('exposes the visit and cancellation fees the customer must see before confirming', () => {
    expect(estimatePrice(rule, { at: day })).toMatchObject({
      visitFeePaise: 10000,
      cancellationFeePaise: 5000,
      cancellationGraceS: 120,
    });
  });
});

describe('money helpers', () => {
  it('rounds basis points half-up to whole paise', () => {
    expect(bps(15001, 2500)).toBe(3750);
    expect(bps(15002, 2500)).toBe(3751);
  });

  it('computes mechanic earnings after commission', () => {
    expect(mechanicEarnings(20000, 0)).toBe(20000);
    expect(mechanicEarnings(20000, 1000)).toBe(18000);
  });
});
