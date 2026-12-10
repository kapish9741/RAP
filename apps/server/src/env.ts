import { z } from 'zod';

import { appEnvSchema, parseEnv } from '@roadside/config/env';

const originList = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url()).min(1));

export const serverEnvSchema = z
  .object({
    APP_ENV: appEnvSchema,
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

    DATABASE_URL: z.url(),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
    REDIS_URL: z.url(),

    /** Public origin of this API as browsers see it. */
    API_PUBLIC_URL: z.url(),
    CUSTOMER_APP_URL: z.url(),
    MECHANIC_APP_URL: z.url(),
    ADMIN_APP_URL: z.url(),
    /** Extra allowed origins, comma-separated (e.g. a phone tunnel URL). Optional. */
    EXTRA_ALLOWED_ORIGINS: originList.optional(),
    /** Parent domain for cross-subdomain cookies, e.g. `.example.in`. Leave empty locally. */
    COOKIE_DOMAIN: z.string().optional(),
    BETTER_AUTH_SECRET: z.string().min(32, 'must be at least 32 characters'),

    /** Shared secret the Cloudflare Worker proxy adds (ADR-0011). Required in staging/production. */
    ORIGIN_AUTH_SECRET: z.string().min(32).optional(),
    /** Header carrying the real client IP, set by the trusted proxy (cf-connecting-ip). */
    CLIENT_IP_HEADER: z.string().optional(),

    EMAIL_TRANSPORT: z.enum(['mailpit', 'resend']).default('mailpit'),
    /** Resend API key (staging/production). Its sending domain must be verified (SPF/DKIM). */
    RESEND_API_KEY: z.string().startsWith('re_').optional(),
    MAILPIT_URL: z.url().default('http://localhost:8025'),
    EMAIL_FROM: z.email(),
    EMAIL_FROM_NAME: z.string().default('Roadside'),

    /** S3-compatible storage: Cloudflare R2 in staging/production, SeaweedFS locally. */
    STORAGE_ENDPOINT: z.url(),
    STORAGE_ACCESS_KEY_ID: z.string().min(1),
    STORAGE_SECRET_ACCESS_KEY: z.string().min(1),
    STORAGE_PRIVATE_BUCKET: z.string().min(3),
    STORAGE_PUBLIC_BUCKET: z.string().min(3),
    STORAGE_PUBLIC_BASE_URL: z.url(),

    /** OpenRouteService key (free Standard plan). Without it every ETA is a labelled approximation. */
    ORS_API_KEY: z.string().min(10).optional(),
    LOCATION_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    /** Shared secret for POST /internal/cron/* locally; Cloud Scheduler uses OIDC in Phase 11. */
    CRON_SECRET: z.string().min(32).optional(),

    /** Web Push VAPID keys (ADR-0008). Generate with `pnpm --filter @roadside/server vapid:generate`. */
    VAPID_PUBLIC_KEY: z
      .string()
      .regex(/^[A-Za-z0-9_-]{80,100}$/)
      .optional(),
    VAPID_PRIVATE_KEY: z
      .string()
      .regex(/^[A-Za-z0-9_-]{40,50}$/)
      .optional(),
    /** Contact for push services, e.g. mailto:ops@example.in. */
    VAPID_SUBJECT: z
      .string()
      .regex(/^(mailto:|https:\/\/)/)
      .optional(),

    /** Allows admins to run the demo simulator (never in production, architecture §13). */
    SIMULATOR_ENABLED: z.stringbool().default(false),

    /** Requests per minute per client IP on /v1/auth/* (sign-in, sign-up, resets). */
    AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(20),

    /** Sentry DSN for the server project; empty disables error reporting. */
    SENTRY_DSN: z.url().optional(),
    /** Build identifier (git SHA) for Sentry releases and logs. */
    RELEASE: z.string().max(64).optional(),

    ENABLE_SWAGGER: z.stringbool().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.EMAIL_TRANSPORT === 'resend' && !env.RESEND_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['RESEND_API_KEY'],
        message: 'is required when EMAIL_TRANSPORT=resend',
      });
    }
    if (env.APP_ENV === 'production' && env.SIMULATOR_ENABLED) {
      ctx.addIssue({
        code: 'custom',
        path: ['SIMULATOR_ENABLED'],
        message: 'must be false in production',
      });
    }
    const deployed = env.APP_ENV === 'staging' || env.APP_ENV === 'production';
    if (!deployed) return;
    for (const key of ['ORIGIN_AUTH_SECRET', 'CLIENT_IP_HEADER', 'COOKIE_DOMAIN'] as const) {
      if (!env[key])
        ctx.addIssue({ code: 'custom', path: [key], message: `is required in ${env.APP_ENV}` });
    }
    for (const key of [
      'API_PUBLIC_URL',
      'CUSTOMER_APP_URL',
      'MECHANIC_APP_URL',
      'ADMIN_APP_URL',
    ] as const) {
      if (!env[key].startsWith('https://')) {
        ctx.addIssue({ code: 'custom', path: [key], message: 'must use https outside local' });
      }
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): ServerEnv {
  return parseEnv(serverEnvSchema, source);
}

/** Origins allowed for CORS, CSRF checks, Better Auth and socket handshakes. */
export function allowedOrigins(env: ServerEnv): string[] {
  return [
    ...new Set([
      new URL(env.CUSTOMER_APP_URL).origin,
      new URL(env.MECHANIC_APP_URL).origin,
      new URL(env.ADMIN_APP_URL).origin,
      ...(env.EXTRA_ALLOWED_ORIGINS ?? []).map((o) => new URL(o).origin),
    ]),
  ];
}

export function swaggerEnabled(env: ServerEnv): boolean {
  return env.ENABLE_SWAGGER ?? env.APP_ENV !== 'production';
}
