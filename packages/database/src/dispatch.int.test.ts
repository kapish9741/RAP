import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, type DbHandle } from './client.js';
import {
  bookings,
  dispatchOffers,
  mechanicProfiles,
  pricingRules,
  serviceRequestEvents,
  serviceRequests,
  users,
} from './schema/index.js';
import { seedCatalog } from './seed/seed.js';
import { createTestRequest, resetTestDatabase, testDatabaseUrl } from './testing.js';

let handle: DbHandle;

beforeAll(async () => {
  await resetTestDatabase();
  handle = createDb({ connectionString: testDatabaseUrl(), max: 2 });
});
afterAll(async () => {
  await handle.close();
});

function pgCode(error: unknown): string | undefined {
  const e = error as { code?: string; cause?: { code?: string } };
  return e.code ?? e.cause?.code;
}
async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(pgCode(error)).toBe(code);
}

async function mechanic(name: string) {
  const [u] = await handle.db
    .insert(users)
    .values({ name, email: `${name}-${Math.random()}@example.com`, role: 'MECHANIC' })
    .returning();
  const [m] = await handle.db
    .insert(mechanicProfiles)
    .values({ userId: u!.id, displayName: name, verificationStatus: 'APPROVED' })
    .returning();
  return m!.id;
}

describe('catalog seed', () => {
  it('creates 7 categories with a live price for each vehicle type, idempotently', async () => {
    await seedCatalog(handle.db);
    await seedCatalog(handle.db);
    const live = await handle.db
      .select()
      .from(pricingRules)
      .where(sql`effective_to IS NULL`);
    expect(live).toHaveLength(14);
  });
});

describe('request invariants', () => {
  it('allows only one live request per phone number', async () => {
    await createTestRequest(handle.db, { phoneE164: '+919800000001' });
    await expectCode(createTestRequest(handle.db, { phoneE164: '+919800000001' }), '23505');
  });

  it('keeps request events append-only', async () => {
    const { requestId } = await createTestRequest(handle.db);
    const [event] = await handle.db
      .insert(serviceRequestEvents)
      .values({ serviceRequestId: requestId, toStatus: 'CREATED', actorType: 'SYSTEM' })
      .returning();
    await expectCode(
      handle.db
        .update(serviceRequestEvents)
        .set({ reason: 'x' })
        .where(eq(serviceRequestEvents.id, event!.id)),
      '23001',
    );
  });
});

describe('dispatch and booking invariants (enforced even if application code is wrong)', () => {
  it('lets a mechanic hold one pending offer and one active booking at a time', async () => {
    const mechanicId = await mechanic('busy');
    const a = await createTestRequest(handle.db);
    const b = await createTestRequest(handle.db);
    const offer = (serviceRequestId: string) => ({
      serviceRequestId,
      mechanicId,
      dispatchAttempt: 1,
      rank: 1,
      score: 0.1,
      distanceM: 900,
      etaS: 300,
      etaSource: 'APPROX' as const,
      estEarningsPaise: 15000,
      expiresAt: new Date(Date.now() + 30_000),
    });
    await handle.db.insert(dispatchOffers).values(offer(a.requestId));
    await expectCode(handle.db.insert(dispatchOffers).values(offer(b.requestId)), '23505');

    const booking = (serviceRequestId: string, guestContactId: string) => ({
      serviceRequestId,
      mechanicId,
      guestContactId,
      kind: 'ROADSIDE' as const,
      startPin: '1234',
    });
    await handle.db.insert(bookings).values(booking(a.requestId, a.guestContactId));
    await expectCode(
      handle.db.insert(bookings).values(booking(b.requestId, b.guestContactId)),
      '23505',
    );
  });

  it('allows a new booking for a request once the previous one is cancelled (re-dispatch)', async () => {
    const r = await createTestRequest(handle.db);
    const first = await mechanic('first');
    const second = await mechanic('second');
    const [b1] = await handle.db
      .insert(bookings)
      .values({
        serviceRequestId: r.requestId,
        mechanicId: first,
        guestContactId: r.guestContactId,
        kind: 'ROADSIDE',
        startPin: '1111',
      })
      .returning();
    await expectCode(
      handle.db
        .insert(bookings)
        .values({
          serviceRequestId: r.requestId,
          mechanicId: second,
          guestContactId: r.guestContactId,
          kind: 'ROADSIDE',
          startPin: '2222',
        }),
      '23505',
    );
    await handle.db
      .update(bookings)
      .set({ status: 'CANCELLED_BY_MECHANIC' })
      .where(eq(bookings.id, b1!.id));
    await handle.db
      .insert(bookings)
      .values({
        serviceRequestId: r.requestId,
        mechanicId: second,
        guestContactId: r.guestContactId,
        kind: 'ROADSIDE',
        startPin: '2222',
      });
  });

  it('rejects malformed PINs and requests owned by nobody', async () => {
    const r = await createTestRequest(handle.db);
    const m = await mechanic('pin');
    await expectCode(
      handle.db
        .insert(bookings)
        .values({
          serviceRequestId: r.requestId,
          mechanicId: m,
          guestContactId: r.guestContactId,
          kind: 'ROADSIDE',
          startPin: '12a4',
        }),
      '23514',
    );
    await expectCode(
      handle.db
        .update(serviceRequests)
        .set({ guestContactId: null })
        .where(eq(serviceRequests.id, r.requestId)),
      '23514',
    );
  });
});
