export interface Point {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6_371_008.8;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in metres. Straight-line only: never present it as road distance. */
export function haversineM(a: Point, b: Point): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Rough road distance/time when no routing provider is available (ADR-0010). Always labelled "approx". */
export const APPROX_ROAD_FACTOR = 1.4;
export const APPROX_URBAN_SPEED_MPS = 25_000 / 3600; // 25 km/h

export function approximateEta(from: Point, to: Point): { distanceM: number; durationS: number } {
  const distanceM = Math.round(haversineM(from, to) * APPROX_ROAD_FACTOR);
  return { distanceM, durationS: Math.round(distanceM / APPROX_URBAN_SPEED_MPS) };
}

export interface BoundingBox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export function inBox(p: Point, box: BoundingBox): boolean {
  return p.lat >= box.minLat && p.lat <= box.maxLat && p.lng >= box.minLng && p.lng <= box.maxLng;
}

/** Sonipat district plus margin: the pilot's service region (configurable later via settings). */
export const SONIPAT_SERVICE_REGION: BoundingBox = {
  minLat: 28.75,
  maxLat: 29.25,
  minLng: 76.75,
  maxLng: 77.25,
};

/**
 * Snaps a point to a fixed grid (~550 m in latitude at 0.005°) so mechanics see only an approximate
 * pickup before accepting. Deterministic snapping can't be averaged away the way random noise can.
 */
export function snapToGrid(p: Point, cellDeg = 0.005): Point {
  const snap = (v: number) => Number((Math.round(v / cellDeg) * cellDeg).toFixed(6));
  return { lat: snap(p.lat), lng: snap(p.lng) };
}

/** Rounds a distance for display before acceptance (to 0.5 km). */
export function roundDistanceM(m: number, stepM = 500): number {
  return Math.max(stepM, Math.round(m / stepM) * stepM);
}
