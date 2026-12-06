import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

import type { Locale } from '@roadside/contracts';
import { newId, schema, type Database } from '@roadside/database';

/** How auth emails leave the system. The server implements this by enqueuing outbox jobs. */
export interface AuthEmailSender {
  sendVerificationEmail(input: {
    to: string;
    name: string;
    url: string;
    locale: Locale;
  }): Promise<void>;
  sendPasswordResetEmail(input: {
    to: string;
    name: string;
    url: string;
    locale: Locale;
  }): Promise<void>;
}

export interface CreateAuthOptions {
  db: Database;
  /** At least 32 random characters (BETTER_AUTH_SECRET). */
  secret: string;
  /** Public origin of the API, e.g. http://localhost:4000 or https://api.example.in. */
  baseURL: string;
  /** Exact origins of the three apps; anything else fails the origin check. */
  trustedOrigins: string[];
  /** Parent domain such as `.example.in` so all subdomains share the session. Unset locally. */
  cookieDomain?: string | undefined;
  secureCookies: boolean;
  /** Header the edge proxy sets with the real client IP (CF-Connecting-IP behind Cloudflare). */
  clientIpHeader?: string | undefined;
  email: AuthEmailSender;
}

export const AUTH_BASE_PATH = '/v1/auth';

function userLocale(user: object): Locale {
  return 'preferredLocale' in user && user.preferredLocale === 'hi' ? 'hi' : 'en';
}

export function createAuth(options: CreateAuthOptions) {
  return betterAuth({
    appName: 'Roadside',
    secret: options.secret,
    baseURL: options.baseURL,
    basePath: AUTH_BASE_PATH,
    trustedOrigins: options.trustedOrigins,
    database: drizzleAdapter(options.db, {
      provider: 'pg',
      usePlural: true,
      schema: {
        users: schema.users,
        sessions: schema.sessions,
        accounts: schema.accounts,
        verifications: schema.verifications,
      },
    }),
    user: {
      additionalFields: {
        // Never accepted from the client: roles are assigned by server code only (ADR-0006).
        role: { type: 'string', input: false, defaultValue: 'CUSTOMER', required: false },
        preferredLocale: { type: 'string', input: false, defaultValue: 'en', required: false },
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await options.email.sendPasswordResetEmail({
          to: user.email,
          name: user.name,
          url,
          locale: userLocale(user),
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24,
      sendVerificationEmail: async ({ user, url }) => {
        await options.email.sendVerificationEmail({
          to: user.email,
          name: user.name,
          url,
          locale: userLocale(user),
        });
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    // Rate limiting is done by the API's Redis-backed limiter, which works across instances.
    rateLimit: { enabled: false },
    advanced: {
      cookiePrefix: 'roadside',
      useSecureCookies: options.secureCookies,
      database: { generateId: () => newId() },
      ...(options.cookieDomain
        ? { crossSubDomainCookies: { enabled: true, domain: options.cookieDomain } }
        : {}),
      ...(options.clientIpHeader
        ? { ipAddress: { ipAddressHeaders: [options.clientIpHeader] } }
        : {}),
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
