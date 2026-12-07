import { describe, expect, it } from 'vitest';

import { ForbiddenError, assertCan, can, type Principal } from './permissions.js';

const customer: Principal = { kind: 'user', userId: 'u-cust', role: 'CUSTOMER' };
const otherCustomer: Principal = { kind: 'user', userId: 'u-other', role: 'CUSTOMER' };
const mechanic: Principal = { kind: 'user', userId: 'u-mech', role: 'MECHANIC' };
const admin: Principal = { kind: 'user', userId: 'u-admin', role: 'ADMIN' };
const guest: Principal = { kind: 'guest', guestContactId: 'g1', serviceRequestId: 'req-1' };
const system: Principal = { kind: 'system' };

const booking = { participantUserIds: ['u-cust', 'u-mech'], serviceRequestId: 'req-1' };

describe('role grants', () => {
  it('lets customers create requests but not accept offers', () => {
    expect(can(customer, 'request:create')).toBe(true);
    expect(can(customer, 'offer:respond')).toBe(false);
  });

  it('lets mechanics respond to offers but not verify mechanics', () => {
    expect(can(mechanic, 'offer:respond')).toBe(true);
    expect(can(mechanic, 'mechanic:verify')).toBe(false);
  });

  it('keeps admin powers away from everyone else', () => {
    for (const p of [customer, mechanic, guest]) {
      expect(can(p, 'booking:assign_manual')).toBe(false);
      expect(can(p, 'pricing:edit')).toBe(false);
    }
    expect(can(admin, 'booking:assign_manual')).toBe(true);
  });

  it('does not let admins act as a customer or mechanic', () => {
    expect(can(admin, 'offer:respond')).toBe(false);
    expect(can(admin, 'payment:confirm')).toBe(false);
  });

  it('gives guests no account features', () => {
    expect(can(guest, 'vehicle:manage')).toBe(false);
    expect(can(guest, 'request:create')).toBe(false);
    expect(can(guest, 'mechanic:onboard')).toBe(false);
  });

  it('lets customers (only) start mechanic onboarding', () => {
    expect(can(customer, 'mechanic:onboard')).toBe(true);
    expect(can(mechanic, 'mechanic:onboard')).toBe(false);
    expect(can(admin, 'mechanic:onboard')).toBe(false);
  });

  it('allows the system principal everything', () => {
    expect(can(system, 'booking:cancel_admin')).toBe(true);
  });
});

describe('ownership scope', () => {
  it('allows participants and rejects other users', () => {
    expect(can(customer, 'booking:read', booking)).toBe(true);
    expect(can(mechanic, 'booking:read', booking)).toBe(true);
    expect(can(otherCustomer, 'booking:read', booking)).toBe(false);
  });

  it('limits guests to the request their token covers', () => {
    expect(can(guest, 'booking:read', booking)).toBe(true);
    expect(can(guest, 'booking:read', { serviceRequestId: 'req-2' })).toBe(false);
    expect(can(guest, 'booking:read', { participantUserIds: ['u-cust'] })).toBe(false);
  });

  it('lets admins read any booking', () => {
    expect(can(admin, 'booking:read', booking)).toBe(true);
  });

  it('still requires the role grant when the user is a participant', () => {
    expect(can(customer, 'booking:transition', booking)).toBe(false);
  });
});

describe('assertCan', () => {
  it('throws a ForbiddenError naming the action', () => {
    expect(() => assertCan(customer, 'pricing:edit')).toThrow(ForbiddenError);
    expect(() => assertCan(admin, 'pricing:edit')).not.toThrow();
  });
});
