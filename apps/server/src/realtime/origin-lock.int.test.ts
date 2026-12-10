import { io as connect } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startHarness, testOrigins, type Harness } from '../test/harness.js';

// Behind the Cloudflare Worker, sockets opened straight against run.app must be refused (ADR-0011).
const SECRET = 'o'.repeat(40);
let h: Harness;
beforeAll(async () => {
  h = await startHarness({ ORIGIN_AUTH_SECRET: SECRET });
});
afterAll(async () => {
  await h.close();
});

function attempt(headers: Record<string, string>): Promise<string> {
  const socket = connect(h.baseUrl, {
    transports: ['websocket'],
    extraHeaders: headers,
    reconnection: false,
    forceNew: true,
  });
  return new Promise((resolve) => {
    socket.once('connect', () => resolve('connected'));
    socket.once('connect_error', (error) => resolve(error.message));
  }).finally(() => socket.disconnect()) as Promise<string>;
}

describe('origin lock on socket upgrades', () => {
  it('refuses an upgrade without the proxy secret', async () => {
    // Refused at the upgrade itself, before authentication is even attempted.
    expect(await attempt({ origin: testOrigins.customer })).toBe('websocket error');
    expect(await attempt({ origin: testOrigins.customer, 'x-origin-auth': 'wrong' })).toBe(
      'websocket error',
    );
  });

  it('lets an upgrade with the secret reach authentication', async () => {
    // No session or guest token, so it gets as far as the auth middleware and no further.
    expect(await attempt({ origin: testOrigins.customer, 'x-origin-auth': SECRET })).toBe(
      'UNAUTHENTICATED',
    );
  });

  it('still rejects plain HTTP without the secret', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/readyz' });
    expect(res.statusCode).toBe(403);
    expect((await h.app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
  });
});
