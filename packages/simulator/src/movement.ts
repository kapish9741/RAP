import { haversineM, type Point } from '@roadside/domain';

/**
 * Walks a polyline ([lng, lat] pairs, as routing providers return) at a fixed speed. `positionAt`
 * returns where a vehicle would be after `elapsedS` seconds and whether it has arrived.
 */
export function createPath(coordinates: Array<[number, number]>) {
  const points: Point[] = coordinates.map(([lng, lat]) => ({ lat, lng }));
  const segments = points.slice(1).map((p, i) => haversineM(points[i]!, p));
  const totalM = segments.reduce((a, b) => a + b, 0);

  return {
    totalM,
    positionAt(
      elapsedS: number,
      speedMps: number,
    ): { point: Point; arrived: boolean; headingDeg: number } {
      let remaining = Math.max(0, elapsedS * speedMps);
      if (points.length === 1 || remaining >= totalM) {
        return { point: points.at(-1)!, arrived: true, headingDeg: 0 };
      }
      for (const [i, length] of segments.entries()) {
        const from = points[i]!;
        const to = points[i + 1]!;
        if (remaining <= length) {
          const f = length === 0 ? 1 : remaining / length;
          const point = {
            lat: from.lat + (to.lat - from.lat) * f,
            lng: from.lng + (to.lng - from.lng) * f,
          };
          const headingDeg = (Math.atan2(to.lng - from.lng, to.lat - from.lat) * 180) / Math.PI;
          return { point, arrived: false, headingDeg: (headingDeg + 360) % 360 };
        }
        remaining -= length;
      }
      return { point: points.at(-1)!, arrived: true, headingDeg: 0 };
    },
  };
}
