// node --test infrastructure/cloudflare/pages-headers.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { contentSecurityPolicy } from './pages-headers.mjs';

test('CSP allows only the API, its websocket, tiles and sentry', () => {
  const csp = contentSecurityPolicy({
    VITE_API_URL: 'https://api.example.in',
    VITE_TILES_URL: 'https://tiles.example.in/sonipat.pmtiles',
    VITE_SENTRY_DSN: 'https://abc@o1.ingest.de.sentry.io/2',
  });
  assert.match(
    csp,
    /connect-src 'self' https:\/\/api\.example\.in wss:\/\/api\.example\.in https:\/\/tiles\.example\.in https:\/\/o1\.ingest\.de\.sentry\.io/,
  );
  assert.match(csp, /script-src 'self';/);
  assert.doesNotMatch(csp, /unsafe-eval/);
});

test('refuses to build a CSP without an API URL', () => {
  assert.throws(() => contentSecurityPolicy({}));
});
