import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { ApiError } from '@roadside/contracts';

import { startHarness, type Harness } from '../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness({ AUTH_RATE_LIMIT_PER_MINUTE: '3' });
});
afterAll(async () => {
  await h.close();
});

describe('auth rate limiting', () => {
  it('returns RATE_LIMITED once a client exceeds the per-minute budget', async () => {
    const attempt = () =>
      h.app.inject({
        method: 'POST',
        url: '/v1/auth/sign-in/email',
        payload: { email: 'nobody@example.com', password: 'wrong-password' },
      });
    for (let i = 0; i < 3; i++) expect((await attempt()).statusCode).toBe(401);
    const limited = await attempt();
    expect(limited.statusCode).toBe(429);
    expect(limited.json<ApiError>().error.code).toBe('RATE_LIMITED');
  });
});
