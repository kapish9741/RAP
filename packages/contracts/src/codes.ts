// Plain constants with no zod import, so browser code can use them without pulling zod into
// the first-load bundle. The zod schemas in errors.ts and common.ts are built from these.

export const errorCodes = [
  'VALIDATION',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'STATE_CONFLICT',
  'RATE_LIMITED',
  'CSRF_REJECTED',
  'IDEMPOTENCY_KEY_REUSED',
  'IDEMPOTENCY_KEY_REQUIRED',
  'ACTIVE_REQUEST_EXISTS',
  'PRICE_CHANGED',
  'OUTSIDE_SERVICE_AREA',
  'OFFER_UNAVAILABLE',
  'MECHANIC_BUSY',
  'PIN_INCORRECT',
  'PIN_LOCKED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof errorCodes)[number];

export const roles = ['CUSTOMER', 'MECHANIC', 'ADMIN'] as const;
export type Role = (typeof roles)[number];

export const locales = ['en', 'hi'] as const;
export type Locale = (typeof locales)[number];
