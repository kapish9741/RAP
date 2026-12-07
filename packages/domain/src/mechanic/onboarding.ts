export const REQUIRED_DOCUMENT_KINDS = ['ID_PROOF', 'DRIVING_LICENSE'] as const;

export interface OnboardingSnapshot {
  displayName: string | null;
  phoneE164: string | null;
  hasPhoto: boolean;
  hasBaseLocation: boolean;
  vehicleTypeCount: number;
  skillCount: number;
  documentKinds: readonly string[];
}

export type OnboardingGap =
  | 'DISPLAY_NAME'
  | 'PHONE'
  | 'PHOTO'
  | 'BASE_LOCATION'
  | 'VEHICLE_TYPES'
  | 'SKILLS'
  | 'DOC_ID_PROOF'
  | 'DOC_DRIVING_LICENSE';

/** Everything still missing before a mechanic can submit for verification. Empty means ready. */
export function onboardingGaps(s: OnboardingSnapshot): OnboardingGap[] {
  const gaps: OnboardingGap[] = [];
  if (!s.displayName?.trim()) gaps.push('DISPLAY_NAME');
  if (!s.phoneE164) gaps.push('PHONE');
  if (!s.hasPhoto) gaps.push('PHOTO');
  if (!s.hasBaseLocation) gaps.push('BASE_LOCATION');
  if (s.vehicleTypeCount === 0) gaps.push('VEHICLE_TYPES');
  if (s.skillCount === 0) gaps.push('SKILLS');
  if (!s.documentKinds.includes('ID_PROOF')) gaps.push('DOC_ID_PROOF');
  if (!s.documentKinds.includes('DRIVING_LICENSE')) gaps.push('DOC_DRIVING_LICENSE');
  return gaps;
}

/** Stores only the last four digits of an Aadhaar number, as XXXX-XXXX-1234 (architecture §12). */
export function maskAadhaarLast4(last4: string): string {
  if (!/^\d{4}$/.test(last4)) throw new Error('Expected exactly 4 digits');
  return `XXXX-XXXX-${last4}`;
}
