import { describe, expect, it } from 'vitest';

import { formatDateTime, formatInr, resources } from './index.js';

function keys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

describe('translations', () => {
  it('Hindi has exactly the same keys as English in every namespace', () => {
    for (const ns of Object.keys(resources.en) as Array<keyof typeof resources.en>) {
      expect(keys(resources.hi[ns]).sort(), `namespace ${ns}`).toEqual(
        keys(resources.en[ns]).sort(),
      );
    }
  });

  it('keeps interpolation placeholders consistent between languages', () => {
    const placeholders = (s: string) => (s.match(/{{\w+}}/g) ?? []).sort();
    const flat = (ns: object) =>
      Object.fromEntries(
        keys(ns).map((k) => [
          k,
          k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], ns),
        ]),
      );
    for (const ns of Object.keys(resources.en) as Array<keyof typeof resources.en>) {
      const en = flat(resources.en[ns]);
      const hi = flat(resources.hi[ns]);
      for (const key of Object.keys(en)) {
        expect(placeholders(String(hi[key])), `${ns}:${key}`).toEqual(
          placeholders(String(en[key])),
        );
      }
    }
  });
});

describe('formatInr', () => {
  it('formats paise as rupees with Indian grouping', () => {
    expect(formatInr(12_550, 'en')).toBe('₹125.50');
    expect(formatInr(15_000_000, 'en')).toBe('₹1,50,000');
  });

  it('rejects fractional paise', () => {
    expect(() => formatInr(10.5, 'en')).toThrow();
  });
});

describe('formatDateTime', () => {
  it('displays UTC instants in Asia/Kolkata', () => {
    // 18:30 UTC is midnight IST the next day.
    expect(formatDateTime(new Date('2026-12-06T18:30:00Z'), 'en')).toContain('7 Dec 2026');
  });
});
