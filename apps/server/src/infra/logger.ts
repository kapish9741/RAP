import pino, { type Logger, type LoggerOptions } from 'pino';

import type { ServerEnv } from '../env.js';

/** Paths that must never reach the logs (architecture §10). */
export const redactPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-origin-auth"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.token',
  '*.guestToken',
  '*.phone',
  '*.phoneE164',
  '*.url',
];

export function loggerOptions(env: Pick<ServerEnv, 'APP_ENV' | 'LOG_LEVEL'>): LoggerOptions {
  // pino-pretty is a dev dependency: never in the production image, even when run with APP_ENV=local.
  const pretty = env.APP_ENV === 'local' && process.env.NODE_ENV !== 'production';
  return {
    level: env.LOG_LEVEL,
    redact: { paths: redactPaths, censor: '[redacted]' },
    // Google Cloud Logging reads `severity`; the default numeric `level` is not understood.
    formatters: { level: (label) => ({ severity: label.toUpperCase(), level: label }) },
    ...(pretty ? { transport: { target: 'pino-pretty', options: { singleLine: true } } } : {}),
  };
}

export function createLogger(env: Pick<ServerEnv, 'APP_ENV' | 'LOG_LEVEL'>): Logger {
  return pino(loggerOptions(env));
}
