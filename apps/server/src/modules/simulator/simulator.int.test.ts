import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { eq, schema } from '@roadside/database';
import { ApiClient, Simulator, createDemoRequest, ensureBots } from '@roadside/simulator';

import { createAdmin } from '../identity/create-admin.js';
import { asApp, startHarness, testOrigins, waitFor, type Harness } from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

describe('demo simulator', () => {
  it('runs a bot through a whole job: offer, accept, drive, arrive, PIN, complete', async () => {
    const sim = new Simulator({
      appEnv: 'test',
      baseUrl: h.baseUrl,
      mechanicOrigin: testOrigins.mechanic,
      customerOrigin: testOrigins.customer,
      db: h.ctx.db.db,
      routing: h.ctx.routing,
      logger: h.ctx.logger,
    });
    // Fast, but under the 150 km/h plausibility limit.
    await sim.start({
      bots: 1,
      durationS: 120,
      customersEveryS: 0,
      behaviour: {
        acceptProbability: 1,
        decisionDelayS: [0, 0.5],
        speedMps: 35,
        movingUpdateS: 1,
        offerPollS: 0.5,
        pinDelayS: 0.2,
        serviceS: [0.5, 1],
      },
    });
    const [bot] = await ensureBots(h.ctx.db.db, 1); // same bot, refreshed; gives us its base
    await waitFor(async () => sim.status().bots[0]?.state === 'idle', 15_000, 'bot online');

    const requestId = await createDemoRequest(
      new ApiClient(h.baseUrl, testOrigins.customer),
      h.ctx.db.db,
      Math.random,
      bot!.base,
    );
    expect(requestId).toBeTruthy();

    const booking = await waitFor(
      async () => {
        const [row] = await h.ctx.db.db
          .select()
          .from(schema.bookings)
          .where(eq(schema.bookings.serviceRequestId, requestId!));
        return row?.status === 'COMPLETED' ? row : null;
      },
      60_000,
      'bot to complete the job',
    );
    expect(booking.isSimulated).toBe(true);
    const [request] = await h.ctx.db.db
      .select()
      .from(schema.serviceRequests)
      .where(eq(schema.serviceRequests.id, requestId!));
    expect(request?.isSimulated).toBe(true);

    const status = await sim.stop();
    expect(status.bots[0]?.jobsCompleted).toBe(1);
    expect(await h.ctx.redis.exists(`p:${bot!.mechanicId}`)).toBe(0); // bot went offline
  }, 90_000);

  it('is refused through the admin API when the simulator is disabled', async () => {
    await createAdmin(h.ctx.db.db, {
      email: 'sim-admin@example.com',
      name: 'Ops',
      password: 'a-long-admin-password',
    });
    const signIn = await h.app.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      payload: { email: 'sim-admin@example.com', password: 'a-long-admin-password' },
    });
    const cookie = (signIn.headers['set-cookie'] as string[])
      .map((c) => c.split(';')[0])
      .join('; ');
    const res = await h.app.inject({
      method: 'POST',
      url: '/v1/admin/simulator/start',
      headers: asApp(cookie, testOrigins.admin),
      payload: { bots: 2 },
    });
    expect(res.statusCode).toBe(403);
    const status = await h.app.inject({
      method: 'GET',
      url: '/v1/admin/simulator',
      headers: { cookie },
    });
    expect(status.json()).toMatchObject({ available: false, running: false });
  });
});
