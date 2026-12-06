import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { ApiError } from '@roadside/contracts';
import { newId } from '@roadside/database';

import { createAdmin } from '../modules/identity/create-admin.js';
import {
  cookieHeader,
  firstUrl,
  startHarness,
  testOrigins,
  waitForEmail,
  type Harness,
} from '../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

const password = 'correct-horse-battery';
const uniqueEmail = () => `user-${newId()}@example.com`;

async function signUp(email: string, extra: Record<string, unknown> = {}) {
  return h.app.inject({
    method: 'POST',
    url: '/v1/auth/sign-up/email',
    payload: {
      name: 'Asha',
      email,
      password,
      callbackURL: `${testOrigins.customer}/verified`,
      ...extra,
    },
  });
}

async function verifiedSession(email: string): Promise<string> {
  await signUp(email);
  const text = await waitForEmail(email, 'Verify your email for Roadside');
  const link = new URL(firstUrl(text));
  const verify = await h.app.inject({ method: 'GET', url: `${link.pathname}${link.search}` });
  expect(verify.statusCode).toBe(302);
  return cookieHeader(verify.headers['set-cookie']);
}

describe('health', () => {
  it('reports ready with all dependencies up', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/readyz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      status: 'ready',
      checks: { database: 'up', redis: 'up', jobs: 'up' },
    });
  });
});

describe('email/password sign-up', () => {
  it('sends a verification email through the job queue and signs in after the link is opened', async () => {
    const email = uniqueEmail();
    const cookie = await verifiedSession(email);

    const me = await h.app.inject({ method: 'GET', url: '/v1/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      email,
      role: 'CUSTOMER',
      emailVerified: true,
      preferredLocale: 'en',
    });
  });

  it('refuses sign-in until the email is verified', async () => {
    const email = uniqueEmail();
    await signUp(email);
    const res = await h.app.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      payload: { email, password },
    });
    expect(res.statusCode).toBe(403);
  });

  it('never lets the client choose a role', async () => {
    const email = uniqueEmail();
    const res = await signUp(email, { role: 'ADMIN' });
    if (res.statusCode === 200) {
      const { rows } = await h.ctx.db.pool.query<{ role: string }>(
        'SELECT role FROM users WHERE email = $1',
        [email],
      );
      expect(rows[0]?.role).toBe('CUSTOMER');
    } else {
      expect(res.statusCode).toBe(400);
    }
  });

  it('sends a password reset email', async () => {
    const email = uniqueEmail();
    await verifiedSession(email);
    const res = await h.app.inject({
      method: 'POST',
      url: '/v1/auth/request-password-reset',
      payload: { email, redirectTo: `${testOrigins.customer}/reset-password` },
    });
    expect(res.statusCode).toBe(200);
    const text = await waitForEmail(email, 'Reset your Roadside password');
    expect(firstUrl(text)).toContain('/v1/auth/reset-password/');
  });
});

describe('admin accounts', () => {
  it('created by the CLI path can sign in and are ADMIN', async () => {
    const email = uniqueEmail();
    await createAdmin(h.ctx.db.db, { email, name: 'Ops', password: 'a-long-admin-password' });
    const signIn = await h.app.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      payload: { email, password: 'a-long-admin-password' },
    });
    expect(signIn.statusCode).toBe(200);
    const me = await h.app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: { cookie: cookieHeader(signIn.headers['set-cookie']) },
    });
    expect(me.json()).toMatchObject({ email, role: 'ADMIN' });
  });
});

describe('/v1/me', () => {
  it('returns the UNAUTHENTICATED envelope without a session', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/v1/me' });
    expect(res.statusCode).toBe(401);
    const body = res.json<ApiError>();
    expect(body.error.code).toBe('UNAUTHENTICATED');
    expect(res.headers['x-request-id']).toBe(body.error.requestId);
  });
});

describe('CSRF protection for cookie-authenticated mutations', () => {
  it('rejects a foreign origin, requires X-Requested-With, and accepts the real app', async () => {
    const cookie = await verifiedSession(uniqueEmail());
    const signOut = (headers: Record<string, string>) =>
      h.app.inject({
        method: 'POST',
        url: '/v1/auth/sign-out',
        headers: { cookie, ...headers },
        payload: {},
      });

    const foreign = await signOut({ origin: 'https://evil.example', 'x-requested-with': 'fetch' });
    expect(foreign.statusCode).toBe(403);
    expect(foreign.json<ApiError>().error.code).toBe('CSRF_REJECTED');

    const noHeader = await signOut({ origin: testOrigins.customer });
    expect(noHeader.statusCode).toBe(403);

    const ok = await signOut({ origin: testOrigins.customer, 'x-requested-with': 'fetch' });
    expect(ok.statusCode).toBe(200);
  });
});
