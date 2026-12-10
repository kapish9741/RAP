// Guest request creation: estimate → create (with Idempotency-Key) → cancel.
// Mind the per-IP rate limits (10 creates / 10 min): run against staging with
// AUTH/request limits raised, or from several load generators.
import http from 'k6/http';
import { check, sleep } from 'k6';

import { BASE_URL, CUSTOMER_ORIGIN, json, sonipatPoint, uuid } from './lib/config.js';

export const options = {
  scenarios: {
    create: {
      executor: 'constant-arrival-rate',
      rate: 2,
      timeUnit: '1s',
      duration: '1m',
      preAllocatedVUs: 10,
    },
  },
  thresholds: { 'http_req_duration{name:create}': ['p(95)<800'], checks: ['rate>0.99'] },
};

export default function () {
  const pickup = { ...sonipatPoint(), accuracyM: 15 };
  const body = { categoryCode: 'TYRE', vehicleType: 'BIKE', pickup };
  const est = http.post(`${BASE_URL}/v1/pricing/estimate`, JSON.stringify(body), {
    headers: { 'content-type': 'application/json' },
    tags: { name: 'estimate' },
  });
  check(est, { 'estimate 200': (r) => r.status === 200 });
  const phone = `+9177${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const created = http.post(
    `${BASE_URL}/v1/service-requests`,
    JSON.stringify({
      ...body,
      contact: { name: 'Load Test', phoneE164: phone },
      consentVersion: 'load',
      acceptedTotalPaise: est.json('totalPaise'),
    }),
    {
      headers: {
        'content-type': 'application/json',
        origin: CUSTOMER_ORIGIN,
        'idempotency-key': uuid(),
      },
      tags: { name: 'create' },
    },
  );
  check(created, { 'create 201': (r) => r.status === 201 });
  if (created.status === 201) {
    sleep(1);
    http.post(
      `${BASE_URL}/v1/service-requests/${created.json('request.id')}/cancel`,
      JSON.stringify({ reason: 'load test' }),
      {
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${created.json('guestToken')}`,
          'idempotency-key': uuid(),
        },
        tags: { name: 'cancel' },
      },
    );
  }
}
