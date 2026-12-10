// Shared settings. Override with: k6 run -e BASE_URL=https://api.example.in -e ORIGIN=... script.js
export const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000';
export const CUSTOMER_ORIGIN = __ENV.CUSTOMER_ORIGIN || 'http://localhost:5173';
export const MECHANIC_ORIGIN = __ENV.MECHANIC_ORIGIN || 'http://localhost:5174';
export const PASSWORD = __ENV.LOADTEST_PASSWORD || '';

export function uuid() {
  // Good enough for idempotency keys in a load test.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** Points around central Sonipat (inside the service region). */
export function sonipatPoint() {
  return {
    lat: 28.9931 + (Math.random() - 0.5) * 0.04,
    lng: 77.0151 + (Math.random() - 0.5) * 0.04,
  };
}

export function json(body, headers = {}) {
  return {
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  };
}
