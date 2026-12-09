/**
 * Approximate public places around Sonipat, used as bot bases and simulated breakdown spots.
 * Coordinates are rounded and approximate; they only need to fall on or near real roads.
 */
export const SONIPAT_LANDMARKS = [
  { name: 'Clock Tower', lat: 28.9931, lng: 77.0151 },
  { name: 'Railway Station', lat: 28.9937, lng: 77.0221 },
  { name: 'Sector 14', lat: 29.001, lng: 77.04 },
  { name: 'Murthal', lat: 29.0285, lng: 77.064 },
  { name: 'Bahalgarh', lat: 28.958, lng: 77.085 },
  { name: 'Rai', lat: 28.9468, lng: 77.096 },
  { name: 'Gohana Road', lat: 28.98, lng: 76.99 },
  { name: 'Kundli', lat: 28.8806, lng: 77.1205 },
  { name: 'Ganaur', lat: 29.1288, lng: 77.0217 },
] as const;

/** A point within `maxM` metres of the centre, uniformly over the disc. */
export function jitter(center: { lat: number; lng: number }, maxM: number, random = Math.random) {
  const r = maxM * Math.sqrt(random());
  const theta = random() * 2 * Math.PI;
  return {
    lat: center.lat + (r * Math.cos(theta)) / 111_320,
    lng: center.lng + (r * Math.sin(theta)) / (111_320 * Math.cos((center.lat * Math.PI) / 180)),
  };
}
