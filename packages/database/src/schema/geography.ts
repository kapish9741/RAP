import { sql } from 'drizzle-orm';
import { customType } from 'drizzle-orm/pg-core';

export interface LatLng {
  lat: number;
  lng: number;
}

/**
 * Parses a PostGIS point as returned by node-postgres: hex-encoded (E)WKB.
 * Layout: byte order (1) · type (4, with 0x20000000 set when an SRID follows) · [SRID (4)] · X (8) · Y (8).
 */
export function parseWkbPoint(hex: string): LatLng {
  const bytes = Buffer.from(hex, 'hex');
  const little = bytes.readUInt8(0) === 1;
  const type = little ? bytes.readUInt32LE(1) : bytes.readUInt32BE(1);
  if ((type & 0xff) !== 1) throw new Error('Not a WKB point');
  const offset = type & 0x20000000 ? 9 : 5;
  const x = little ? bytes.readDoubleLE(offset) : bytes.readDoubleBE(offset);
  const y = little ? bytes.readDoubleLE(offset + 8) : bytes.readDoubleBE(offset + 8);
  return { lat: y, lng: x };
}

/** `geography(Point, 4326)`; values are `{ lat, lng }` in the app (note: PostGIS order is lng, lat). */
export const geographyPoint = customType<{ data: LatLng; driverData: string }>({
  dataType: () => 'geography(Point, 4326)',
  toDriver: (value) => sql`ST_SetSRID(ST_MakePoint(${value.lng}, ${value.lat}), 4326)::geography`,
  fromDriver: (value) => parseWkbPoint(value),
});
