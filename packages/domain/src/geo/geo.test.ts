import { describe, expect, it } from 'vitest';

import {
  SONIPAT_SERVICE_REGION,
  approximateEta,
  haversineM,
  roundDistanceM,
  snapToGrid,
} from './distance.js';
import { checkPlausibility, type LocationFix } from './plausibility.js';

const clockTower = { lat: 28.9931, lng: 77.0151 };
const now = Date.parse('2026-12-07T10:00:00Z');
const fix = (over: Partial<LocationFix> = {}): LocationFix => ({
  ...clockTower,
  accuracyM: 20,
  recordedAt: now,
  ...over,
});
const region = SONIPAT_SERVICE_REGION;

describe('haversineM', () => {
  it('measures ~1.45 km between two Sonipat points 0.0149° apart in longitude', () => {
    expect(haversineM(clockTower, { lat: 28.9931, lng: 77.03 })).toBeGreaterThan(1440);
    expect(haversineM(clockTower, { lat: 28.9931, lng: 77.03 })).toBeLessThan(1460);
  });

  it('is zero for the same point', () => {
    expect(haversineM(clockTower, clockTower)).toBe(0);
  });
});

describe('approximateEta', () => {
  it('applies the 1.4 road factor at 25 km/h', () => {
    const { distanceM, durationS } = approximateEta(clockTower, { lat: 28.9931, lng: 77.03 });
    expect(distanceM).toBeGreaterThan(2000);
    expect(durationS).toBeCloseTo(distanceM / (25_000 / 3600), -1);
  });
});

describe('snapToGrid', () => {
  it('moves the point by at most ~half a cell and is deterministic', () => {
    const snapped = snapToGrid({ lat: 28.99312, lng: 77.01543 });
    expect(haversineM(snapped, { lat: 28.99312, lng: 77.01543 })).toBeLessThan(400);
    expect(snapToGrid({ lat: 28.99312, lng: 77.01543 })).toEqual(snapped);
  });

  it('maps nearby points to the same cell, hiding the exact position', () => {
    expect(snapToGrid({ lat: 28.989, lng: 77.014 })).toEqual(
      snapToGrid({ lat: 28.991, lng: 77.016 }),
    );
  });
});

describe('roundDistanceM', () => {
  it('rounds to 0.5 km and never shows 0', () => {
    expect(roundDistanceM(1260)).toBe(1500);
    expect(roundDistanceM(90)).toBe(500);
  });
});

describe('checkPlausibility', () => {
  it('accepts a good fix inside the region and marks it dispatchable', () => {
    expect(checkPlausibility(fix(), { serverNow: now, region })).toMatchObject({
      accept: true,
      dispatchable: true,
      flags: [],
    });
  });

  it('stores but does not dispatch on mediocre accuracy', () => {
    expect(checkPlausibility(fix({ accuracyM: 250 }), { serverNow: now, region })).toMatchObject({
      accept: true,
      dispatchable: false,
      flags: ['LOW_ACCURACY'],
    });
  });

  it('rejects very poor accuracy, out-of-region fixes and clock skew', () => {
    expect(checkPlausibility(fix({ accuracyM: 900 }), { serverNow: now, region }).flags).toEqual([
      'LOW_ACCURACY',
    ]);
    expect(
      checkPlausibility(fix({ lat: 28.6139, lng: 77.209 }), { serverNow: now, region }).flags,
    ).toEqual(['OUT_OF_REGION']);
    expect(
      checkPlausibility(fix({ recordedAt: now + 60_000 }), { serverNow: now, region }).flags,
    ).toEqual(['CLOCK_SKEW']);
  });

  it('flags an impossible jump as TELEPORT', () => {
    const previous = fix({ recordedAt: now - 10_000 });
    const jumped = fix({ lat: 29.05, recordedAt: now }); // ~6.3 km in 10 s
    const result = checkPlausibility(jumped, { serverNow: now, previous, region });
    expect(result.flags).toEqual(['TELEPORT']);
    expect(result.accept).toBe(false);
  });

  it('accepts normal riding speed and ignores GPS jitter', () => {
    const previous = fix({ recordedAt: now - 5_000 });
    const moved = fix({ lat: 28.9935, recordedAt: now }); // ~45 m in 5 s ≈ 32 km/h
    expect(checkPlausibility(moved, { serverNow: now, previous, region }).accept).toBe(true);
    const jitter = fix({ lng: 77.0152, recordedAt: now });
    expect(checkPlausibility(jitter, { serverNow: now, previous, region }).speedMps).toBe(0);
  });

  it('silently drops out-of-order fixes', () => {
    const previous = fix({ recordedAt: now });
    expect(
      checkPlausibility(fix({ recordedAt: now - 1000 }), { serverNow: now, previous, region }),
    ).toEqual({
      accept: false,
      dispatchable: false,
      flags: [],
    });
  });
});
