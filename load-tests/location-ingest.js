// Mechanic location ingestion over REST at the en-route cadence (every 5 s per mechanic).
// Seed accounts first: LOADTEST_PASSWORD=... pnpm --filter @roadside/server loadtest:seed -- --count 50
import http from 'k6/http';
import { check, sleep } from 'k6';

import { BASE_URL, MECHANIC_ORIGIN, PASSWORD, sonipatPoint } from './lib/config.js';

const MECHANICS = Number(__ENV.MECHANICS || 50);
export const options = {
  vus: MECHANICS,
  duration: '2m',
  thresholds: {
    'http_req_duration{name:location}': ['p(95)<300'],
    'checks{name:location}': ['rate>0.99'],
  },
};

const headers = {
  'content-type': 'application/json',
  origin: MECHANIC_ORIGIN,
  'x-requested-with': 'fetch',
};

export default function () {
  // Each VU is one mechanic; k6 keeps cookies per VU, so sign in once.
  if (__ITER === 0) {
    const r = http.post(
      `${BASE_URL}/v1/auth/sign-in/email`,
      JSON.stringify({ email: `load-${__VU}@sim.roadside.invalid`, password: PASSWORD }),
      { headers },
    );
    check(r, { 'signed in': (x) => x.status === 200 });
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
