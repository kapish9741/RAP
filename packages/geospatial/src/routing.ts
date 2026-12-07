import { approximateEta, type Point } from '@roadside/domain';

export type EtaSource = 'ROUTED' | 'APPROX';

export interface Eta {
  distanceM: number;
  durationS: number;
  source: EtaSource;
}

export interface Route extends Eta {
  /** [lng, lat] pairs along the road. Approximate routes are a straight segment. */
  coordinates: Array<[number, number]>;
}

/** Road travel time and geometry (ADR-0010). Implementations must never throw: they fall back. */
export interface RoutingProvider {
  etas(origins: Point[], destination: Point): Promise<Eta[]>;
  route(from: Point, to: Point): Promise<Route>;
}

/** Straight line × road factor at urban speed, always labelled APPROX. */
export const approximateRouting: RoutingProvider = {
  etas: async (origins, destination) =>
    origins.map((o) => ({ ...approximateEta(o, destination), source: 'APPROX' })),
  route: async (from, to) => ({
    ...approximateEta(from, to),
    source: 'APPROX',
    coordinates: [
      [from.lng, from.lat],
      [to.lng, to.lat],
    ],
  }),
};

/** Minimal cache contract so Redis stays an injected detail (and tests can use a Map). */
export interface RoutingCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
}

export interface OrsOptions {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  cache?: RoutingCache | undefined;
  cacheTtlSeconds?: number;
  /** After this many consecutive failures, skip the provider for `breakerCooldownMs`. */
  breakerThreshold?: number;
  breakerCooldownMs?: number;
  now?: () => number;
  onError?: (error: unknown) => void;
}

/** ~100 m precision: nearby requests share cache entries without leaking exact positions. */
const roundKey = (p: Point) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;

/**
 * OpenRouteService (driving-car profile; ORS has no two-wheeler profile, so bikes slightly
 * overestimate). One matrix request covers all candidates. Falls back to APPROX on any failure.
 */
export function createOrsRouting(options: OrsOptions): RoutingProvider {
  const baseUrl = options.baseUrl ?? 'https://api.openrouteservice.org';
  const timeoutMs = options.timeoutMs ?? 1500;
  const ttl = options.cacheTtlSeconds ?? 60;
  const threshold = options.breakerThreshold ?? 3;
  const cooldown = options.breakerCooldownMs ?? 60_000;
  const now = options.now ?? Date.now;
  let failures = 0;
  let openUntil = 0;

  async function call<T>(path: string, body: unknown): Promise<T | null> {
    if (now() < openUntil) return null;
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          authorization: options.apiKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`ORS ${response.status}`);
      failures = 0;
      return (await response.json()) as T;
    } catch (error) {
      failures += 1;
      if (failures >= threshold) openUntil = now() + cooldown;
      options.onError?.(error);
      return null;
    }
  }

  return {
    async etas(origins, destination) {
      if (origins.length === 0) return [];
      const key = `route:m:${roundKey(destination)}:${origins.map(roundKey).join('|')}`;
      const cached = await options.cache?.get(key).catch(() => null);
      if (cached) return JSON.parse(cached) as Eta[];

      const result = await call<{
        durations?: Array<Array<number | null>>;
        distances?: Array<Array<number | null>>;
      }>('/v2/matrix/driving-car', {
        locations: [...origins, destination].map((p) => [p.lng, p.lat]),
        sources: origins.map((_, i) => i),
        destinations: [origins.length],
        metrics: ['duration', 'distance'],
      });
      const etas = await approximateRouting.etas(origins, destination);
      if (result?.durations && result.distances) {
        origins.forEach((_, i) => {
          const durationS = result.durations?.[i]?.[0];
          const distanceM = result.distances?.[i]?.[0];
          // A null cell means ORS couldn't route that pair; keep the labelled approximation.
          if (typeof durationS === 'number' && typeof distanceM === 'number') {
            etas[i] = {
              durationS: Math.round(durationS),
              distanceM: Math.round(distanceM),
              source: 'ROUTED',
            };
          }
        });
        await options.cache?.set(key, JSON.stringify(etas), ttl).catch(() => undefined);
      }
      return etas;
    },

    async route(from, to) {
      const key = `route:r:${roundKey(from)}:${roundKey(to)}`;
      const cached = await options.cache?.get(key).catch(() => null);
      if (cached) return JSON.parse(cached) as Route;

      const result = await call<{
        features?: Array<{
          geometry: { coordinates: Array<[number, number]> };
          properties: { summary: { distance: number; duration: number } };
        }>;
      }>('/v2/directions/driving-car/geojson', {
        coordinates: [
          [from.lng, from.lat],
          [to.lng, to.lat],
        ],
      });
      const feature = result?.features?.[0];
      if (!feature) return approximateRouting.route(from, to);
      const route: Route = {
        coordinates: feature.geometry.coordinates,
        distanceM: Math.round(feature.properties.summary.distance),
        durationS: Math.round(feature.properties.summary.duration),
        source: 'ROUTED',
      };
      await options.cache?.set(key, JSON.stringify(route), 24 * 3600).catch(() => undefined);
      return route;
    },
  };
}
