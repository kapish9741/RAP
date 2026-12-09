import { z } from 'zod';

export const overviewSchema = z.object({
  now: z.object({
    mechanicsOnline: z.number().int(),
    searching: z.number().int(),
    activeBookings: z.number().int(),
    pendingVerifications: z.number().int(),
    openComplaints: z.number().int(),
    disputedPayments: z.number().int(),
  }),
  last7Days: z.array(
    z.object({
      day: z.string(),
      requests: z.number().int(),
      completed: z.number().int(),
      noMechanic: z.number().int(),
    }),
  ),
  kpis: z.object({
    medianAssignSeconds: z.number().nullable(),
    noMechanicRate: z.number().nullable(),
    offerAcceptanceRate: z.number().nullable(),
    settledRevenuePaise: z.number().int(),
  }),
  includesSimulated: z.boolean(),
});
export type Overview = z.infer<typeof overviewSchema>;

export const adminBookingRowSchema = z.object({
  id: z.uuid(),
  requestId: z.uuid(),
  status: z.string(),
  kind: z.string(),
  categoryCode: z.string(),
  customerName: z.string(),
  mechanicName: z.string(),
  createdAt: z.iso.datetime(),
  isSimulated: z.boolean(),
});

export const adminRequestRowSchema = z.object({
  id: z.uuid(),
  status: z.string(),
  categoryCode: z.string(),
  vehicleType: z.string(),
  contactName: z.string(),
  contactPhoneE164: z.string(),
  landmark: z.string().nullable(),
  pickup: z.object({ lat: z.number(), lng: z.number() }),
  createdAt: z.iso.datetime(),
  isSimulated: z.boolean(),
});

export const adminEventSchema = z.object({
  scope: z.enum(['REQUEST', 'BOOKING', 'OFFER', 'PAYMENT']),
  status: z.string(),
  actorType: z.string(),
  reason: z.string().nullable(),
  at: z.iso.datetime(),
});

export const eligibleMechanicSchema = z.object({
  mechanicId: z.uuid(),
  displayName: z.string(),
  distanceM: z.number().nullable(),
  online: z.boolean(),
  isSimulated: z.boolean(),
});

export const manualAssignSchema = z.object({
  mechanicId: z.uuid(),
  reason: z.string().trim().min(3).max(300),
});
export const adminCancelSchema = z.object({
  reason: z.string().trim().min(3).max(300),
  redispatch: z.boolean().default(false),
});
