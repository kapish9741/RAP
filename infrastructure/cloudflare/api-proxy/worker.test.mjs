// node --test infrastructure/cloudflare/api-proxy/worker.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toOrigin } from './worker.js';

const env = { ORIGIN_URL: 'https://roadside-abc-el.a.run.app', ORIGIN_AUTH_SECRET: 's'.repeat(40) };

test('rewrites to the origin, keeps path and query, adds the secret and client IP', () => {
  const req = new Request('https://api.example.in/v1/me?x=1', {
    headers: { 'cf-connecting-ip': '203.0.113.9', cookie: 'a=b' },
  });
  const out = toOrigin(req, env);
  assert.equal(out.url, 'https://roadside-abc-el.a.run.app/v1/me?x=1');
  assert.equal(out.headers.get('x-origin-auth'), env.ORIGIN_AUTH_SECRET);
  assert.equal(out.headers.get('x-client-ip'), '203.0.113.9');
  assert.equal(out.headers.get('cookie'), 'a=b');
  assert.equal(out.redirect, 'manual');
});

test('drops spoofed proxy headers from the visitor', () => {
  const req = new Request('https://api.example.in/healthz', {
    headers: { 'x-origin-auth': 'forged', 'x-client-ip': '1.2.3.4', 'x-forwarded-for': '1.2.3.4' },
  });
  const out = toOrigin(req, env);
  assert.equal(out.headers.get('x-origin-auth'), env.ORIGIN_AUTH_SECRET);
  assert.equal(out.headers.get('x-client-ip'), null);
  assert.equal(out.headers.get('x-forwarded-for'), null);
});
