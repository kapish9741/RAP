// Mechanic location ingestion over REST at the en-route cadence (every 5 s per mechanic).
// Seed accounts first: LOADTEST_PASSWORD=... pnpm --filter @roadside/server loadtest:seed -- --count 50
import http from 'k6/http';
import { check, sleep } from 'k6';

import { BASE_URL, MECHANIC_ORIGIN, PASSWORD, sonipatPoint } from './lib/config.js';

const MECHANICS = Number(__ENV.MECHANICS || 50);
export const options = {
  vus: MECHANICS,
  duration: __ENV.DURATION || '2m',
  thresholds: {
    'http_req_duration{name:location}': ['p(95)<300'],
    'checks{name:location}': ['rate>0.99'],
  },
};

const base = {
  'content-type': 'application/json',
  origin: MECHANIC_ORIGIN,
  'x-requested-with': 'fetch',
};
let headers = base;

export default function () {
  // Each VU is one mechanic and signs in once. k6 empties its cookie jar between iterations,
  // so the session cookie is kept here and sent by hand.
  if (__ITER === 0) {
    const r = http.post(
      `${BASE_URL}/v1/auth/sign-in/email`,
      JSON.stringify({ email: `load-${__VU}@sim.roadside.invalid`, password: PASSWORD }),
      { headers: base },
    );
    check(r, { 'signed in': (x) => x.status === 200 });
    const token = r.cookies['roadside.session_token']?.[0]?.value ?? '';
    headers = { ...base, cookie: `roadside.session_token=${token}` };
    const p = sonipatPoint();
    http.post(
      `${BASE_URL}/v1/mechanic/presence`,
      JSON.stringify({ online: true, fix: { ...p, accuracyM: 10, recordedAt: Date.now() } }),
      { headers },
    );
  }
  const p = sonipatPoint();
  const res = http.post(
    `${BASE_URL}/v1/mechanic/location`,
    JSON.stringify({ lat: p.lat, lng: p.lng, accuracyM: 10, recordedAt: Date.now() }),
    {
      headers,
      tags: { name: 'location' },
    },
  );
  // THROTTLED/IMPLAUSIBLE acks are expected outcomes, not errors.
  check(res, { 'location accepted or throttled': (r) => r.status === 200 }, { name: 'location' });
  sleep(5);
}
