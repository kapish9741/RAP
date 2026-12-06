import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { newId } from '@roadside/database';

import { rooms } from '../infra/publisher.js';
import {
  cookieHeader,
  firstUrl,
  startHarness,
  testOrigins,
  waitForEmail,
  type Harness,
} from '../test/harness.js';

let h: Harness;
const sockets: Socket[] = [];

beforeAll(async () => {
  h = await startHarness();
});
afterEach(() => {
  sockets.splice(0).forEach((s) => s.disconnect());
});
afterAll(async () => {
  await h.close();
});

function open(headers: Record<string, string>, auth: Record<string, unknown> = {}): Socket {
  const socket = connect(h.baseUrl, {
    transports: ['websocket'],
    extraHeaders: headers,
    auth,
    reconnection: false,
    forceNew: true,
  });
  sockets.push(socket);
  return socket;
}

/** Resolves to 'connected' or the connect_error message. */
function outcome(socket: Socket): Promise<string> {
  return new Promise((resolve) => {
    socket.once('connect', () => resolve('connected'));
    socket.once('connect_error', (error) => resolve(error.message));
  });
}

async function signedInCookie(): Promise<{ cookie: string; userId: string }> {
  const email = `rt-${newId()}@example.com`;
  await h.app.inject({
    method: 'POST',
    url: '/v1/auth/sign-up/email',
    payload: {
      name: 'Ravi',
      email,
      password: 'correct-horse-battery',
      callbackURL: testOrigins.customer,
    },
  });
  const link = new URL(firstUrl(await waitForEmail(email, 'Verify your email for Roadside')));
  const verify = await h.app.inject({ method: 'GET', url: `${link.pathname}${link.search}` });
  const cookie = cookieHeader(verify.headers['set-cookie']);
  const me = await h.app.inject({ method: 'GET', url: '/v1/me', headers: { cookie } });
  return { cookie, userId: me.json<{ id: string }>().id };
}

describe('socket handshake', () => {
  it('rejects connections without credentials', async () => {
    expect(await outcome(open({ origin: testOrigins.customer }))).toBe('UNAUTHENTICATED');
  });

  it('rejects an unknown guest token', async () => {
    const socket = open({ origin: testOrigins.customer }, { guestToken: `gt_${'A'.repeat(43)}` });
    expect(await outcome(socket)).toBe('UNAUTHENTICATED');
  });

  it('rejects a foreign Origin even with a valid session cookie', async () => {
    const { cookie } = await signedInCookie();
    expect(await outcome(open({ origin: 'https://evil.example', cookie }))).not.toBe('connected');
  });

  it('connects with a session cookie and receives events published to the user room', async () => {
    const { cookie, userId } = await signedInCookie();
    const socket = open({ origin: testOrigins.customer, cookie });
    expect(await outcome(socket)).toBe('connected');

    const received = new Promise((resolve) => socket.once('test:ping', resolve));
    h.ctx.publisher.toRoom(rooms.user(userId), 'test:ping', { hello: 'world' });
    expect(await received).toEqual({ hello: 'world' });
  });

  it('refuses to join rooms the user is not authorised for', async () => {
    const { cookie } = await signedInCookie();
    const socket = open({ origin: testOrigins.customer, cookie });
    await outcome(socket);
    const reply: unknown = await socket.emitWithAck('room:join', { room: rooms.admin });
    expect(reply).toEqual({ ok: false, code: 'FORBIDDEN' });
    const invalid: unknown = await socket.emitWithAck('room:join', { room: 42 });
    expect(invalid).toEqual({ ok: false, code: 'VALIDATION' });
  });
});
