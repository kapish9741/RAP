import type { Role } from '@roadside/contracts';

/** Who is acting. Built on the server from a session or guest token, never from client input. */
export type Principal =
  | { kind: 'user'; userId: string; role: Role }
  | { kind: 'guest'; guestContactId: string; serviceRequestId: string }
  | { kind: 'system' };

export const actions = [
  // customer and guest
  'request:create',
  'request:read',
  'request:cancel',
  'booking:read',
  'booking:cancel',
  'quote:respond',
  'payment:confirm',
  'payment:dispute',
  'review:create',
  'complaint:create',
  'vehicle:manage',
  'customer:profile_manage',
  'mechanic:onboard',
  'push:subscribe',
  // mechanic
  'mechanic:profile_manage',
  'mechanic:presence',
  'offer:respond',
  'booking:transition',
  'quote:submit',
  'payment:record',
  'ledger:read_own',
  // admin
  'admin:dashboard',
  'mechanic:verify',
  'booking:assign_manual',
  'booking:cancel_admin',
  'pricing:edit',
  'ledger:settle',
  'complaint:resolve',
  'audit:read',
  'user:manage',
  'simulator:control',
] as const;
export type Action = (typeof actions)[number];

const customerActions: readonly Action[] = [
  'request:create',
  'request:read',
  'request:cancel',
  'booking:read',
  'booking:cancel',
  'quote:respond',
  'payment:confirm',
  'payment:dispute',
  'review:create',
  'complaint:create',
  'vehicle:manage',
  'customer:profile_manage',
  'mechanic:onboard',
  'push:subscribe',
];

/** A guest token covers exactly one request, so guests get the customer actions minus account features. */
const accountOnly: readonly Action[] = [
  'vehicle:manage',
  'request:create',
  'customer:profile_manage',
  'mechanic:onboard',
];
const guestActions = customerActions.filter((a) => !accountOnly.includes(a));

const mechanicActions: readonly Action[] = [
  'mechanic:profile_manage',
  'mechanic:presence',
  'offer:respond',
  'booking:read',
  'booking:transition',
  'booking:cancel',
  'quote:submit',
  'payment:record',
  'ledger:read_own',
  'complaint:create',
  'push:subscribe',
];

const adminActions: readonly Action[] = [
  'admin:dashboard',
  'mechanic:verify',
  'booking:assign_manual',
  'booking:cancel_admin',
  'pricing:edit',
  'ledger:settle',
  'complaint:resolve',
  'audit:read',
  'user:manage',
  'simulator:control',
  'request:read',
  'booking:read',
  'push:subscribe',
];

const grants: Record<Role | 'GUEST', ReadonlySet<Action>> = {
  CUSTOMER: new Set(customerActions),
  MECHANIC: new Set(mechanicActions),
  ADMIN: new Set(adminActions),
  GUEST: new Set(guestActions),
};

/**
 * Who a specific record belongs to. Passing a scope adds an ownership check on top of the role
 * grant: users must be a participant, guests must hold the token for that request.
 */
export interface ResourceScope {
  participantUserIds?: readonly string[];
  serviceRequestId?: string;
}

export function can(principal: Principal, action: Action, scope?: ResourceScope): boolean {
  if (principal.kind === 'system') return true;

  const granted =
    principal.kind === 'guest' ? grants.GUEST.has(action) : grants[principal.role].has(action);
  if (!granted) return false;
  if (!scope) return true;

  if (principal.kind === 'guest') {
    return (
      scope.serviceRequestId !== undefined && scope.serviceRequestId === principal.serviceRequestId
    );
  }
  if (principal.role === 'ADMIN') return true;
  return scope.participantUserIds?.includes(principal.userId) ?? false;
}

export class ForbiddenError extends Error {
  readonly code = 'FORBIDDEN';

  constructor(readonly action: Action) {
    super(`Not allowed: ${action}`);
    this.name = 'ForbiddenError';
  }
}

export function assertCan(principal: Principal, action: Action, scope?: ResourceScope): void {
  if (!can(principal, action, scope)) throw new ForbiddenError(action);
}
