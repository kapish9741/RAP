// Writes _headers and _redirects into a built app for Cloudflare Pages, with a CSP built from the
// same VITE_* URLs the app was built with (so nothing is hard-coded or guessed).
// Usage: VITE_API_URL=... [VITE_TILES_URL=...] [VITE_MAP_ASSETS_URL=...] [VITE_SENTRY_DSN=...] \
//        node infrastructure/cloudflare/pages-headers.mjs apps/customer-web/dist
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const origin = (value) => (value ? new URL(value).origin : null);

export function contentSecurityPolicy(env) {
  const api = origin(env.VITE_API_URL);
  if (!api) throw new Error('VITE_API_URL is required');
  const ws = api.replace(/^http/, 'ws');
  const tiles = origin(env.VITE_TILES_URL);
  const assets = origin(env.VITE_MAP_ASSETS_URL);
  // Sentry's ingest host comes from the DSN (e.g. o123.ingest.de.sentry.io).
  const sentry = env.VITE_SENTRY_DSN ? `https://${new URL(env.VITE_SENTRY_DSN).host}` : null;
  const list = (...xs) => xs.filter(Boolean).join(' ');
  return [
    "default-src 'self'",
    "script-src 'self'",
    // MapLibre and Radix set inline style attributes.
    "style-src 'self' 'unsafe-inline'",
    `img-src ${list("'self'", 'data:', 'blob:', tiles, assets)}`,
    "font-src 'self'",
    `connect-src ${list("'self'", api, ws, tiles, assets, sentry)}`,
    // MapLibre runs its parsers in blob: workers; the service worker is same-origin.
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

export function headersFile(env) {
  return `/*
  Content-Security-Policy: ${contentSecurityPolicy(env)}
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: geolocation=(self), camera=(self), microphone=(), payment=()
  Cross-Origin-Opener-Policy: same-origin

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/sw.js
  Cache-Control: no-cache
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dist = process.argv[2];
  if (!dist) throw new Error('Usage: node pages-headers.mjs <dist dir>');
  writeFileSync(join(dist, '_headers'), headersFile(process.env));
  // Single-page app: every path serves index.html.
  writeFileSync(join(dist, '_redirects'), '/*  /index.html  200\n');
  process.stdout.write(`Wrote _headers and _redirects to ${dist}\n`);
}
