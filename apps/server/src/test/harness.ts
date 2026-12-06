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
export async function startHarness(): Promise<Harness> {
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
  });
  const ctx = await createAppContext(env, { superviseJobs: true, logger: createLogger(env) });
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
