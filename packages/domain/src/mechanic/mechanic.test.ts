import { describe, expect, it } from 'vitest';

import { maskAadhaarLast4, onboardingGaps } from './onboarding.js';
import {
  canEdit,
  isDispatchable,
  verificationMachine,
  type VerificationStatus,
} from './verification.js';

describe('mechanic verification machine', () => {
  it('follows draft → submitted → approved, with rejection and resubmission', () => {
    let s: VerificationStatus = 'DRAFT';
    s = verificationMachine.next(s, 'SUBMIT', 'MECHANIC');
    s = verificationMachine.next(s, 'REJECT', 'ADMIN');
    expect(s).toBe('REJECTED');
    s = verificationMachine.next(s, 'SUBMIT', 'MECHANIC');
    s = verificationMachine.next(s, 'APPROVE', 'ADMIN');
    expect(s).toBe('APPROVED');
  });

  it('only lets admins decide and only mechanics submit', () => {
    expect(verificationMachine.can('SUBMITTED', 'APPROVE', 'MECHANIC')).toBe(false);
    expect(verificationMachine.can('DRAFT', 'SUBMIT', 'ADMIN')).toBe(false);
  });

  it('suspends and reinstates approved mechanics only', () => {
    expect(verificationMachine.can('SUBMITTED', 'SUSPEND', 'ADMIN')).toBe(false);
    expect(verificationMachine.next('SUSPENDED', 'REINSTATE', 'ADMIN')).toBe('APPROVED');
  });

  it('allows dispatch only when approved', () => {
    const all: VerificationStatus[] = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SUSPENDED'];
    expect(all.filter(isDispatchable)).toEqual(['APPROVED']);
  });
});

describe('canEdit', () => {
  it('locks identity and capabilities after submission but not operational settings', () => {
    expect(canEdit('DRAFT', 'identity')).toBe(true);
    expect(canEdit('SUBMITTED', 'identity')).toBe(false);
    expect(canEdit('APPROVED', 'capabilities')).toBe(false);
    expect(canEdit('APPROVED', 'operational')).toBe(true);
    expect(canEdit('REJECTED', 'capabilities')).toBe(true);
  });

  it('locks everything while suspended', () => {
    expect(canEdit('SUSPENDED', 'operational')).toBe(false);
  });
});

describe('onboardingGaps', () => {
  const complete = {
    displayName: 'Raju Auto Works',
    phoneE164: '+919812345678',
    hasPhoto: true,
    hasBaseLocation: true,
    vehicleTypeCount: 1,
    skillCount: 2,
    documentKinds: ['ID_PROOF', 'DRIVING_LICENSE', 'SHOP_PHOTO'],
  };

  it('is empty for a complete profile', () => {
    expect(onboardingGaps(complete)).toEqual([]);
  });

  it('lists every missing item', () => {
    expect(
      onboardingGaps({ ...complete, phoneE164: null, skillCount: 0, documentKinds: ['ID_PROOF'] }),
    ).toEqual(['PHONE', 'SKILLS', 'DOC_DRIVING_LICENSE']);
  });
});

describe('maskAadhaarLast4', () => {
  it('stores only the masked form', () => {
    expect(maskAadhaarLast4('1234')).toBe('XXXX-XXXX-1234');
  });

  it('refuses anything but four digits, so a full number can never slip through', () => {
    expect(() => maskAadhaarLast4('123412341234')).toThrow();
    expect(() => maskAadhaarLast4('12a4')).toThrow();
  });
});
