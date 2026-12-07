import { defineMachine } from '../machine/machine.js';

export type VerificationStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
export type VerificationEvent = 'SUBMIT' | 'APPROVE' | 'REJECT' | 'SUSPEND' | 'REINSTATE';
export type VerificationActor = 'MECHANIC' | 'ADMIN';

export const verificationMachine = defineMachine<
  VerificationStatus,
  VerificationEvent,
  VerificationActor
>('mechanic_verification', [
  { event: 'SUBMIT', from: ['DRAFT', 'REJECTED'], to: 'SUBMITTED', actors: ['MECHANIC'] },
  { event: 'APPROVE', from: ['SUBMITTED'], to: 'APPROVED', actors: ['ADMIN'] },
  { event: 'REJECT', from: ['SUBMITTED'], to: 'REJECTED', actors: ['ADMIN'] },
  { event: 'SUSPEND', from: ['APPROVED'], to: 'SUSPENDED', actors: ['ADMIN'] },
  { event: 'REINSTATE', from: ['SUSPENDED'], to: 'APPROVED', actors: ['ADMIN'] },
]);

/** Only approved mechanics can go online or receive offers. */
export function isDispatchable(status: VerificationStatus): boolean {
  return status === 'APPROVED';
}

export type ProfileFieldGroup = 'identity' | 'capabilities' | 'operational';

/**
 * What a mechanic may edit in each state. Identity and capabilities are what the admin verified,
 * so they lock once submitted; operational settings (radius, base, hours) stay editable.
 */
export function canEdit(status: VerificationStatus, group: ProfileFieldGroup): boolean {
  if (status === 'SUSPENDED') return false;
  if (group === 'operational') return true;
  return status === 'DRAFT' || status === 'REJECTED';
}
