import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseWkbPoint } from './geography.js';

describe('parseWkbPoint', () => {
  it('reads EWKB with SRID as PostGIS returns it (Sonipat clock tower)', () => {
    // SELECT ST_SetSRID(ST_MakePoint(77.0151, 28.9931), 4326)::geography
    const hex = '0101000020E6100000DB8AFD65F740534058A835CD3BFE3C40';
    const point = parseWkbPoint(hex);
    expect(point.lng).toBeCloseTo(77.0151, 6);
    expect(point.lat).toBeCloseTo(28.9931, 6);
  });

  it('rejects non-point geometries', () => {
    expect(() => parseWkbPoint('010200000000000000')).toThrow();
  });
});

describe('migrations', () => {
  it('never quote the geography type (drizzle-kit does this for custom types)', () => {
    const dir = new URL('../../migrations/', import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql'))) {
      expect(readFileSync(new URL(file, dir), 'utf8'), file).not.toContain('"geography(');
    }
  });
});
