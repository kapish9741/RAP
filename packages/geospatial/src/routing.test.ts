import { afterEach, describe, expect, it, vi } from 'vitest';

import { approximateRouting, createOrsRouting, type RoutingCache } from './routing.js';

const pickup = { lat: 28.9931, lng: 77.0151 };
const mechanics = [
  { lat: 29.0, lng: 77.02 },
  { lat: 28.98, lng: 77.0 },
];

afterEach(() => vi.unstubAllGlobals());

function memoryCache(): RoutingCache & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    get: async (k) => store.get(k) ?? null,
    set: async (k, v) => void store.set(k, v),
  };
}

describe('approximateRouting', () => {
  it('labels every result APPROX', async () => {
    const etas = await approximateRouting.etas(mechanics, pickup);
    expect(etas.every((e) => e.source === 'APPROX')).toBe(true);
  });
});

describe('OpenRouteService provider', () => {
  it('makes one matrix call for all candidates and returns ROUTED etas', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ durations: [[300], [420]], distances: [[2100], [3300]] }));
    vi.stubGlobal('fetch', fetchMock);
    const ors = createOrsRouting({ apiKey: 'k' });

    const etas = await ors.etas(mechanics, pickup);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(etas).toEqual([
      { durationS: 300, distanceM: 2100, source: 'ROUTED' },
      { durationS: 420, distanceM: 3300, source: 'ROUTED' },
    ]);
    const body = JSON.parse(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string,
    ) as {
      locations: number[][];
      destinations: number[];
    };
    expect(body.locations[0]).toEqual([77.02, 29.0]); // ORS wants [lng, lat]
    expect(body.destinations).toEqual([2]);
  });

  it('falls back to labelled APPROX etas when ORS fails, and opens the breaker after repeated failures', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('quota', { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    let clock = 0;
    const ors = createOrsRouting({
      apiKey: 'k',
      breakerThreshold: 2,
      breakerCooldownMs: 1000,
      now: () => clock,
    });

    for (let i = 0; i < 2; i++) {
      expect((await ors.etas(mechanics, pickup)).every((e) => e.source === 'APPROX')).toBe(true);
    }
    await ors.etas(mechanics, pickup);
    expect(fetchMock).toHaveBeenCalledTimes(2); // breaker open: third call skipped
    clock = 2000;
    await ors.etas(mechanics, pickup);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('keeps APPROX for pairs ORS cannot route', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ durations: [[300], [null]], distances: [[2100], [null]] }),
        ),
    );
    const etas = await createOrsRouting({ apiKey: 'k' }).etas(mechanics, pickup);
    expect(etas.map((e) => e.source)).toEqual(['ROUTED', 'APPROX']);
  });

  it('serves repeated requests from the cache', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ durations: [[300], [420]], distances: [[2100], [3300]] }));
    vi.stubGlobal('fetch', fetchMock);
    const cache = memoryCache();
    const ors = createOrsRouting({ apiKey: 'k', cache });
    await ors.etas(mechanics, pickup);
    await ors.etas(mechanics, pickup);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect([...cache.store.keys()][0]).not.toContain('77.0151'); // keys use rounded coordinates
  });

  it('returns road geometry for a route, or a straight approximate segment on failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          features: [
            {
              geometry: {
                coordinates: [
                  [77.0, 28.98],
                  [77.01, 28.99],
                ],
              },
              properties: { summary: { distance: 1500, duration: 240 } },
            },
          ],
        }),
      ),
    );
    expect(await createOrsRouting({ apiKey: 'k' }).route(mechanics[1]!, pickup)).toMatchObject({
      source: 'ROUTED',
      distanceM: 1500,
    });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    const fallback = await createOrsRouting({ apiKey: 'k' }).route(mechanics[1]!, pickup);
    expect(fallback.source).toBe('APPROX');
    expect(fallback.coordinates).toHaveLength(2);
  });
});
