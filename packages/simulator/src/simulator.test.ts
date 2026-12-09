import { describe, expect, it } from 'vitest';

import { haversineM } from '@roadside/domain';

import { SimulatorForbiddenError, assertSimulatorAllowed } from './guard.js';
import { SONIPAT_LANDMARKS, jitter } from './landmarks.js';
import { createPath } from './movement.js';

describe('production guard', () => {
  it('refuses production no matter what', () => {
    expect(() =>
      assertSimulatorAllowed({ APP_ENV: 'production', SIMULATOR_ENABLED: true }),
    ).toThrow(SimulatorForbiddenError);
  });

  it('respects an explicit disable and allows local/staging', () => {
    expect(() => assertSimulatorAllowed({ APP_ENV: 'staging', SIMULATOR_ENABLED: false })).toThrow(
      SimulatorForbiddenError,
    );
    expect(() => assertSimulatorAllowed({ APP_ENV: 'staging' })).not.toThrow();
    expect(() =>
      assertSimulatorAllowed({ APP_ENV: 'local', SIMULATOR_ENABLED: true }),
    ).not.toThrow();
  });
});

describe('landmarks and jitter', () => {
  it('keeps every landmark inside the pilot service region', () => {
    for (const l of SONIPAT_LANDMARKS) {
      expect(l.lat).toBeGreaterThan(28.75);
      expect(l.lat).toBeLessThan(29.25);
      expect(l.lng).toBeGreaterThan(76.75);
      expect(l.lng).toBeLessThan(77.25);
    }
  });

  it('jitters within the requested radius', () => {
    const c = SONIPAT_LANDMARKS[0];
    for (let i = 0; i < 200; i++) expect(haversineM(c, jitter(c, 800))).toBeLessThanOrEqual(801);
  });
});

describe('createPath', () => {
  const path = createPath([
    [77.0, 28.99],
    [77.01, 28.99],
    [77.01, 29.0],
  ]);

  it('moves along the line at the given speed and reports arrival', () => {
    const halfway = path.positionAt(path.totalM / 2 / 10, 10);
    expect(halfway.arrived).toBe(false);
    expect(halfway.point.lat).toBeGreaterThanOrEqual(28.99);
    const end = path.positionAt(path.totalM / 10 + 1, 10);
    expect(end).toMatchObject({ arrived: true, point: { lat: 29.0, lng: 77.01 } });
  });

  it('starts at the first point', () => {
    expect(path.positionAt(0, 10).point).toEqual({ lat: 28.99, lng: 77.0 });
  });
});
