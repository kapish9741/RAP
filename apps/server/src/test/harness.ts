import type { AddressInfo } from 'node:net';

import type { FastifyInstance } from 'fastify';

import { resetTestDatabase, testDatabaseUrl } from '@roadside/database/testing';

import { buildApiApp } from '../api/app.js';
import { createAppContext, type AppContext } from '../context.js';
import { loadEnv } from '../env.js';
import { createLogger } from '../infra/logger.js';
import { attachRealtime, type RealtimeServer } from '../realtime/server.js';
import { startWorker } from '../worker/worker.js';

export const testOrigins = {
  customer: 'http://localhost:5173',
  mechanic: 'http://localhost:5174',
  admin: 'http://localhost:5175',
};

export interface Harness {
  ctx: AppContext;
  app: FastifyInstance;
  realtime: RealtimeServer;
  baseUrl: string;
  close: () => Promise<void>;
}

/** A full server (API + realtime + worker) on a random port against the test database. */
export async function startHarness(overrides: Record<string, string> = {}): Promise<Harness> {
  await resetTestDatabase();
  const env = loadEnv({
    APP_ENV: 'test',
    LOG_LEVEL: 'warn',
    DATABASE_URL: testDatabaseUrl(),
    DATABASE_POOL_MAX: '4',
    REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:63790/1',
    API_PUBLIC_URL: 'http://localhost:4000',
    CUSTOMER_APP_URL: testOrigins.customer,
    MECHANIC_APP_URL: testOrigins.mechanic,
    ADMIN_APP_URL: testOrigins.admin,
    BETTER_AUTH_SECRET: 'integration-test-secret-integration-test-secret',
    MAILPIT_URL: process.env.MAILPIT_URL ?? 'http://localhost:8025',
    EMAIL_FROM: 'no-reply@roadside.test',
    // Functional tests make many auth calls from one IP; rate-limit.int.test.ts covers the limiter.
    AUTH_RATE_LIMIT_PER_MINUTE: '10000',
    STORAGE_ENDPOINT: process.env.TEST_S3_ENDPOINT ?? 'http://localhost:8333',
    STORAGE_ACCESS_KEY_ID: 'roadside',
    STORAGE_SECRET_ACCESS_KEY: 'roadside-local-secret',
    STORAGE_PRIVATE_BUCKET: 'roadside-private',
    STORAGE_PUBLIC_BUCKET: 'roadside-public',
    STORAGE_PUBLIC_BASE_URL: `${process.env.TEST_S3_ENDPOINT ?? 'http://localhost:8333'}/roadside-public`,
    ...overrides,
  });
  const ctx = await createAppContext(env, { superviseJobs: true, logger: createLogger(env) });
  // Start every test file with empty ephemeral state (rate-limit counters, presence).
  await ctx.redis.flushdb();
  const app = await buildApiApp(ctx);
  await app.ready();
  const realtime = attachRealtime(app.server, ctx);
  await startWorker(ctx);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as AddressInfo;

  return {
    ctx,
    app,
    realtime,
    baseUrl: `http://127.0.0.1:${port}`,
    async close() {
      await realtime.close();
      await app.close();
      await ctx.close();
    },
  };
}

/** Polls Mailpit until a message to `to` with `subject` arrives, then returns its text body. */
export async function waitForEmail(
  to: string,
  subject: string,
  timeoutMs = 15_000,
): Promise<string> {
  const mailpit = process.env.MAILPIT_URL ?? 'http://localhost:8025';
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const search = await fetch(
      `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
    );
    const { messages } = (await search.json()) as {
      messages: Array<{ ID: string; Subject: string }>;
    };
    const match = messages.find((m) => m.Subject === subject);
    if (match) {
      const message = await fetch(`${mailpit}/api/v1/message/${match.ID}`);
      return ((await message.json()) as { Text: string }).Text;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No email "${subject}" to ${to} within ${timeoutMs} ms`);
}

export function firstUrl(text: string): string {
  const match = /https?:\/\/\S+/.exec(text);
  if (!match) throw new Error('No URL in email');
  return match[0];
}

/** Collapses Set-Cookie headers into a Cookie request header. */
export function cookieHeader(setCookie: string | string[] | undefined): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return list.map((c) => c.split(';')[0]).join('; ');
}

/** Signs up, follows the verification email, and returns the session cookie. */
export async function verifiedSession(
  h: Harness,
  email: string,
  name = 'Test User',
): Promise<string> {
  await h.app.inject({
    method: 'POST',
    url: '/v1/auth/sign-up/email',
    payload: { name, email, password: 'correct-horse-battery', callbackURL: testOrigins.customer },
  });
  const link = new URL(firstUrl(await waitForEmail(email, 'Verify your email for Roadside')));
  const verify = await h.app.inject({ method: 'GET', url: `${link.pathname}${link.search}` });
  return cookieHeader(verify.headers['set-cookie']);
}

/** Headers for a cookie-authenticated mutation from the customer app (passes the CSRF guard). */
export function asApp(cookie: string, origin = testOrigins.customer): Record<string, string> {
  return { cookie, origin, 'x-requested-with': 'fetch' };
}

/** Builds a multipart/form-data body with one file field, for app.inject. */
export function multipartFile(bytes: Uint8Array, filename: string, contentType: string) {
  const boundary = `----roadside${Date.now()}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([head, Buffer.from(bytes), tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

/** Smallest valid PNG/PDF headers that magic-byte detection recognises. */
export const samplePng = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1,
  0, 0, 0, 1, 8, 6, 0, 0, 0,
]);
export const samplePdf = new TextEncoder().encode(
  '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n',
);

/** A signed-in mechanic whose profile is already APPROVED, with bike + tyre skills by default. */
export async function approvedMechanic(
  h: Harness,
  name = 'Mech',
): Promise<{ cookie: string; userId: string; mechanicId: string }> {
  const {
    newId: id,
    schema: s,
    eq: equals,
    seedReferenceData: seed,
  } = await import('@roadside/database');
  await seed(h.ctx.db.db);
  const cookie = await verifiedSession(h, `${name.toLowerCase()}-${id()}@example.com`, name);
  const started = await h.app.inject({
    method: 'POST',
    url: '/v1/mechanic/onboarding',
    headers: asApp(cookie, testOrigins.mechanic),
  });
  const mechanicId = started.json<{ id: string }>().id;
  const [row] = await h.ctx.db.db
    .update(s.mechanicProfiles)
    .set({
      verificationStatus: 'APPROVED',
      phoneE164: '+919812345678',
      baseLocation: { lat: 28.9931, lng: 77.0151 },
    })
    .where(equals(s.mechanicProfiles.id, mechanicId))
    .returning();
  await h.ctx.db.db
    .insert(s.mechanicVehicleTypes)
    .values({ mechanicId, vehicleType: 'BIKE' })
    .onConflictDoNothing();
  const [skill] = await h.ctx.db.db
    .select()
    .from(s.skills)
    .where(equals(s.skills.code, 'TYRE_REPAIR'));
  await h.ctx.db.db
    .insert(s.mechanicSkills)
    .values({ mechanicId, skillId: skill!.id })
    .onConflictDoNothing();
  return { cookie, userId: row!.userId, mechanicId };
}

/** A GPS fix in central Sonipat with the current device time. */
export function sonipatFix(
  over: Partial<{ lat: number; lng: number; accuracyM: number; recordedAt: number }> = {},
) {
  return { lat: 28.9931, lng: 77.0151, accuracyM: 15, recordedAt: Date.now(), ...over };
}
