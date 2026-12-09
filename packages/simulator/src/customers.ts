import { eq, schema, type Database } from '@roadside/database';

import type { ApiClient } from './http.js';
import { SONIPAT_LANDMARKS, jitter } from './landmarks.js';

const PROBLEMS = ['TYRE', 'TYRE', 'BATTERY', 'MINOR_MECHANICAL', 'FUEL', 'LOCKOUT', 'DIAGNOSTICS'];

/**
 * Creates one demo breakdown through the public guest API (like the customer app), then marks it
 * `is_simulated` so it is badged and excluded from real reporting.
 */
export async function createDemoRequest(
  api: ApiClient,
  db: Database,
  random: () => number = Math.random,
  at?: { lat: number; lng: number },
): Promise<string | null> {
  const landmark = SONIPAT_LANDMARKS[Math.floor(random() * SONIPAT_LANDMARKS.length)]!;
  const pickup = at ?? jitter(landmark, 1200, random);
  const body = {
    categoryCode: PROBLEMS[Math.floor(random() * PROBLEMS.length)]!,
    vehicleType: random() < 0.6 ? 'BIKE' : 'CAR',
    pickup: { ...pickup, accuracyM: 15 },
  };
  const priced = await api.post<{ totalPaise: number }>('/v1/pricing/estimate', body, {
    idempotent: false,
  });
  if (priced.status !== 200) return null;
  const created = await api.post<{ request: { id: string } }>('/v1/service-requests', {
    ...body,
    landmark: `Near ${landmark.name} (demo)`,
    contact: {
      name: 'Demo Customer',
      phoneE164: `+9188${String(Math.floor(random() * 1e8)).padStart(8, '0')}`,
    },
    consentVersion: 'demo',
    acceptedTotalPaise: priced.body.totalPaise,
  });
  if (created.status !== 201) return null;
  const id = created.body.request.id;
  await db
    .update(schema.serviceRequests)
    .set({ isSimulated: true })
    .where(eq(schema.serviceRequests.id, id));
  return id;
}
