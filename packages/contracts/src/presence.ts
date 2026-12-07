import { z } from 'zod';

export const locationFixSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(100_000),
  /** Device time of the fix, ms since epoch (GeolocationPosition.timestamp). */
  recordedAt: z.number().int().positive(),
  speedMps: z.number().min(0).max(200).nullish(),
  heading: z.number().min(0).max(360).nullish(),
});
export type LocationFix = z.infer<typeof locationFixSchema>;

export const presenceInputSchema = z.discriminatedUnion('online', [
  z.object({ online: z.literal(true), fix: locationFixSchema }),
  z.object({ online: z.literal(false) }),
]);

export const presenceStateSchema = z.object({
  online: z.boolean(),
  /** Online with a good-enough fix to receive offers. */
  dispatchable: z.boolean(),
  lastFixAt: z.iso.datetime().nullable(),
  /** Minimum ms between location updates the server will accept right now. */
  minIntervalMs: z.number().int(),
});
export type PresenceState = z.infer<typeof presenceStateSchema>;

export const locationAckSchema = z.object({
  accepted: z.boolean(),
  reason: z.enum(['OK', 'THROTTLED', 'IMPLAUSIBLE', 'NOT_ONLINE']),
  presence: presenceStateSchema,
});
export type LocationAck = z.infer<typeof locationAckSchema>;

export const liveMechanicSchema = z.object({
  mechanicId: z.uuid(),
  displayName: z.string(),
  lat: z.number(),
  lng: z.number(),
  accuracyM: z.number(),
  lastFixAt: z.iso.datetime(),
  isFlagged: z.boolean(),
  isSimulated: z.boolean(),
});
export type LiveMechanic = z.infer<typeof liveMechanicSchema>;
