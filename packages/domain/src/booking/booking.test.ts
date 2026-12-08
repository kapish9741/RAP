import { describe, expect, it } from 'vitest';

import {
  arrivalCheck,
  canMarkUnreachable,
  checkPin,
  customerCancellationFee,
  formatPin,
} from './rules.js';

describe('start PIN', () => {
  const booking = { startPin: '0427', pinAttempts: 0, pinLocked: false };

  it('formats any 0–9999 value as four digits', () => {
    expect(formatPin(7)).toBe('0007');
    expect(() => formatPin(10_000)).toThrow();
  });

  it('accepts the right PIN and counts down wrong ones', () => {
    expect(checkPin('0427', booking)).toEqual({ ok: true });
    expect(checkPin('1111', booking)).toEqual({
      ok: false,
      reason: 'WRONG',
      attemptsLeft: 4,
      nowLocked: false,
    });
  });

  it('locks on the fifth wrong attempt and stays locked even for the right PIN', () => {
    expect(checkPin('1111', { ...booking, pinAttempts: 4 })).toEqual({
      ok: false,
      reason: 'WRONG',
      attemptsLeft: 0,
      nowLocked: true,
    });
    expect(checkPin('0427', { ...booking, pinAttempts: 5 })).toEqual({
      ok: false,
      reason: 'LOCKED',
    });
    expect(checkPin('0427', { ...booking, pinLocked: true })).toEqual({
      ok: false,
      reason: 'LOCKED',
    });
  });
});

describe('arrivalCheck', () => {
  const pickup = { lat: 28.9931, lng: 77.0151 };

  it('verifies arrival within 300 m with a decent fix', () => {
    expect(arrivalCheck({ lat: 28.9945, lng: 77.0151, accuracyM: 20 }, pickup)).toMatchObject({
      geoUnverified: false,
    });
  });

  it('allows but flags far-away or low-accuracy arrivals, and missing fixes', () => {
    expect(arrivalCheck({ lat: 29.0, lng: 77.0151, accuracyM: 20 }, pickup).geoUnverified).toBe(
      true,
    );
    expect(arrivalCheck({ ...pickup, accuracyM: 400 }, pickup).geoUnverified).toBe(true);
    expect(arrivalCheck(null, pickup)).toEqual({ distanceM: null, geoUnverified: true });
  });
});

describe('customer unreachable', () => {
  it('needs 10 minutes after arrival', () => {
    const arrived = new Date('2026-12-07T10:00:00Z');
    expect(canMarkUnreachable(arrived, new Date('2026-12-07T10:09:59Z'))).toBe(false);
    expect(canMarkUnreachable(arrived, new Date('2026-12-07T10:10:00Z'))).toBe(true);
    expect(canMarkUnreachable(null, new Date())).toBe(false);
  });
});

describe('customer cancellation fee', () => {
  const rule = { cancellationFeePaise: 5000, cancellationGraceS: 120 };
  const assignedAt = new Date('2026-12-07T10:00:00Z');

  it('is free within the grace period or before the mechanic sets off', () => {
    expect(
      customerCancellationFee(
        { status: 'EN_ROUTE', assignedAt },
        rule,
        new Date('2026-12-07T10:01:00Z'),
      ),
    ).toBe(0);
    expect(
      customerCancellationFee(
        { status: 'ASSIGNED', assignedAt },
        rule,
        new Date('2026-12-07T10:05:00Z'),
      ),
    ).toBe(0);
  });

  it('charges once the mechanic is on the way and the grace period has passed', () => {
    expect(
      customerCancellationFee(
        { status: 'EN_ROUTE', assignedAt },
        rule,
        new Date('2026-12-07T10:05:00Z'),
      ),
    ).toBe(5000);
  });
});
