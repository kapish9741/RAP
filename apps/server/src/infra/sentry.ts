import * as Sentry from '@sentry/node';

import type { ServerEnv } from '../env.js';

/** Headers and fields that must never leave the server (architecture §12). */
const SENSITIVE_HEADERS = [
  'authorization',
  'cookie',
  'x-origin-auth',
  'x-cron-secret',
  'idempotency-key',
];

/**
 * Error reporting (no performance tracing, to stay in the free tier). Disabled without a DSN.
 * Request bodies, cookies and user details are stripped before anything is sent.
 */
export function initSentry(env: ServerEnv): boolean {
  if (!env.SENTRY_DSN) return false;
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.APP_ENV,
    release: env.RELEASE,
    // Collect no user info, cookies, headers, bodies or query strings (DPDP, architecture §12).
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request) {
        delete event.request.cookies;
        delete event.request.data;
        for (const h of SENSITIVE_HEADERS) delete event.request.headers?.[h];
      }
      delete event.user;
      return event;
    },
  });
  return true;
}

export function captureError(
  error: unknown,
  context: { requestId?: string; route?: string } = {},
): void {
  Sentry.captureException(error, {
    tags: { requestId: context.requestId ?? 'none', route: context.route ?? 'none' },
  });
}

export function flushSentry(): Promise<boolean> {
  return Sentry.flush(2_000);
}
