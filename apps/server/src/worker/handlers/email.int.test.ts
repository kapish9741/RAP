import type { Job } from 'pg-boss';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { OfferView, RequestView } from '@roadside/contracts';
import { eq, schema, sql } from '@roadside/database';
import { EmailDeliveryError, type EmailTransport } from '@roadside/notifications';

import type { JobData } from '../../infra/jobs.js';
import {
  CONSENT,
  asApp,
  idem,
  onlineMechanic,
  startHarness,
  testOrigins,
  verifiedSession,
  waitFor,
  waitForEmail,
  type Harness,
} from '../../test/harness.js';
import { emailSendHandler } from './email-send.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterEach(async () => {
  await h.ctx.redis.flushdb();
  await h.ctx.db.db.execute(
    sql`UPDATE mechanic_profiles SET last_location_at = now() - interval '1 day'`,
  );
});
afterAll(async () => {
  await h.close();
});

const job = (data: Partial<JobData<'email.send'>> = {}): Job<JobData<'email.send'>> =>
  ({
    id: 'j1',
    name: 'email.send',
    data: {
      template: 'booking.cancelled',
      to: 'someone@example.com',
      name: 'Asha',
      url: 'http://localhost:5173/',
      locale: 'en',
      dedupeKey: `test:${Math.random()}`,
      data: {},
      ...data,
    },
  }) as unknown as Job<JobData<'email.send'>>;

describe('email delivery log', () => {
  it('sends each logical email once even if the job runs twice', async () => {
    let sent = 0;
    const transport: EmailTransport = {
      name: 'fake',
      send: async () => ({ providerMessageId: `m${++sent}` }),
    };
    const handler = emailSendHandler({ db: h.ctx.db, email: transport, logger: h.ctx.logger });
    const j = job();
    await handler([j]);
    await handler([j]);
    expect(sent).toBe(1);
    const [row] = await h.ctx.db.db
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.dedupeKey, j.data.dedupeKey));
    expect(row).toMatchObject({
      status: 'SENT',
      attempts: 1,
      provider: 'fake',
      providerMessageId: 'm1',
    });
  });

  it('records permanent failures without retrying, and retries transient ones', async () => {
    const permanent: EmailTransport = {
      name: 'fake',
      send: () => Promise.reject(new EmailDeliveryError('400', false)),
    };
    const j = job();
    await emailSendHandler({ db: h.ctx.db, email: permanent, logger: h.ctx.logger })([j]); // no throw
    const [row] = await h.ctx.db.db
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.dedupeKey, j.data.dedupeKey));
    expect(row?.status).toBe('FAILED');

    const transient: EmailTransport = {
      name: 'fake',
      send: () => Promise.reject(new EmailDeliveryError('503', true)),
    };
    await expect(
      emailSendHandler({ db: h.ctx.db, email: transient, logger: h.ctx.logger })([job()]),
    ).rejects.toThrow();
  });
});

describe('customer emails', () => {
  it('emails a registered customer when a mechanic is assigned', async () => {
    const email = `registered-${Date.now()}@example.com`;
    const cookie = await verifiedSession(h, email, 'Meera');
    await h.app.inject({
      method: 'PATCH',
      url: '/v1/customer/profile',
      headers: asApp(cookie),
      payload: { phoneE164: '+919811122233' },
    });
    const m = await onlineMechanic(h, 'Mailer');

    const body = {
      categoryCode: 'TYRE',
      vehicleType: 'BIKE',
      pickup: { lat: 28.9931, lng: 77.0151, accuracyM: 10 },
    };
    const priced = (
      await h.app.inject({ method: 'POST', url: '/v1/pricing/estimate', payload: body })
    ).json<{ totalPaise: number }>();
    const created = await h.app.inject({
      method: 'POST',
      url: '/v1/service-requests',
      headers: { ...asApp(cookie), ...idem() },
      payload: { ...body, consentVersion: CONSENT, acceptedTotalPaise: priced.totalPaise },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json<{ guestToken: string | null }>().guestToken).toBeNull();
    const requestId = created.json<{ request: RequestView }>().request.id;

    const offer = await waitFor(
      async () =>
        (
          await h.app.inject({
            method: 'GET',
            url: '/v1/mechanic/offers',
            headers: { cookie: m.cookie },
          })
        ).json<OfferView[]>()[0],
      15_000,
      'offer',
    );
    await h.app.inject({
      method: 'POST',
      url: `/v1/offers/${offer.id}/accept`,
      headers: { ...asApp(m.cookie, testOrigins.mechanic), ...idem() },
    });

    const text = await waitForEmail(email, 'Mailer is on the way');
    expect(text).toContain(`/request/${requestId}`);
    const logged = await waitFor(
      async () => {
        const [row] = await h.ctx.db.db
          .select()
          .from(schema.notifications)
          .where(eq(schema.notifications.toAddress, email))
          .orderBy(sql`created_at DESC`);
        return row?.template === 'booking.assigned' && row.status === 'SENT' ? row : null;
      },
      10_000,
      'delivery log',
    );
    expect(logged.provider).toBe('mailpit');
  });

  it('logs verification emails too', async () => {
    const email = `verify-${Date.now()}@example.com`;
    await verifiedSession(h, email, 'Kiran');
    const [row] = await h.ctx.db.db
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.toAddress, email));
    expect(row).toMatchObject({ template: 'auth.verify-email', status: 'SENT' });
  });
});
