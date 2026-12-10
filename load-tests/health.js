// Baseline: how fast is a trivial request through the whole stack?
import http from 'k6/http';
import { check } from 'k6';

import { BASE_URL } from './lib/config.js';

export const options = {
  vus: 20,
  duration: '30s',
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<200'] },
};

export default function () {
  const res = http.get(`${BASE_URL}/readyz`);
  check(res, { ready: (r) => r.status === 200 });
}
