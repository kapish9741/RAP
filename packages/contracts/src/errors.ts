import { z } from 'zod';

import { errorCodes, type ErrorCode } from './codes.js';

/** Clients translate these codes; the server never sends stack traces (architecture §10). */
export const errorCodeSchema = z.enum(errorCodes);

export const apiErrorSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    requestId: z.string(),
    /** Field-level problems for VALIDATION errors, keyed by dotted path. */
    fields: z.record(z.string(), z.array(z.string())).optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

/** HTTP status for each code. Keeping it here means server and tests agree. */
export const errorStatus: Record<ErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  STATE_CONFLICT: 409,
  RATE_LIMITED: 429,
  CSRF_REJECTED: 403,
  IDEMPOTENCY_KEY_REUSED: 422,
  IDEMPOTENCY_KEY_REQUIRED: 400,
  ACTIVE_REQUEST_EXISTS: 409,
  PRICE_CHANGED: 409,
  OUTSIDE_SERVICE_AREA: 400,
  OFFER_UNAVAILABLE: 409,
  MECHANIC_BUSY: 409,
  PIN_INCORRECT: 400,
  PIN_LOCKED: 423,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL: 500,
};
