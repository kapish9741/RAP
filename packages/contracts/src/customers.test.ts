import { describe, expect, it } from 'vitest';

import { regNumberSchema } from './customers.js';
import { availabilitySlotSchema, mechanicIdentityInputSchema } from './mechanics.js';

describe('regNumberSchema', () => {
  it('normalises Haryana plates', () => {
    expect(regNumberSchema.parse('hr 10 ab 1234')).toBe('HR10AB1234');
    expect(regNumberSchema.parse('HR-06-1234')).toBe('HR061234');
  });

  it('accepts Bharat series and rejects junk', () => {
    expect(regNumberSchema.parse('22 BH 1234 AA')).toBe('22BH1234AA');
    expect(regNumberSchema.safeParse('ABC').success).toBe(false);
  });
});

describe('mechanic identity input', () => {
  it('never accepts a full Aadhaar number', () => {
    const base = { displayName: 'Raju', phoneE164: '+919812345678' };
    expect(mechanicIdentityInputSchema.safeParse({ ...base, aadhaarLast4: '1234' }).success).toBe(
      true,
    );
    expect(
      mechanicIdentityInputSchema.safeParse({ ...base, aadhaarLast4: '123412341234' }).success,
    ).toBe(false);
  });
});

describe('availability slots', () => {
  it('requires start before end in HH:MM', () => {
    expect(
      availabilitySlotSchema.safeParse({ dayOfWeek: 1, start: '09:00', end: '18:00' }).success,
    ).toBe(true);
    expect(
      availabilitySlotSchema.safeParse({ dayOfWeek: 1, start: '18:00', end: '09:00' }).success,
    ).toBe(false);
    expect(
      availabilitySlotSchema.safeParse({ dayOfWeek: 7, start: '09:00', end: '10:00' }).success,
    ).toBe(false);
  });
});
