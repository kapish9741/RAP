import { z } from 'zod';

import { phoneE164Schema } from './common.js';
import { vehicleTypeSchema } from './customers.js';
import { latLngSchema } from './geo.js';
import { paymentViewSchema, quoteViewSchema, reviewViewSchema } from './money.js';

export const serviceCategorySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  nameEn: z.string(),
  nameHi: z.string(),
  descriptionEn: z.string(),
  descriptionHi: z.string(),
  requiresTowing: z.boolean(),
  vehicleTypes: z.array(vehicleTypeSchema),
});
export type ServiceCategory = z.infer<typeof serviceCategorySchema>;

export const priceLineSchema = z.object({
  code: z.enum(['BASE', 'NIGHT_SURCHARGE', 'TOWING_DISTANCE']),
  amountPaise: z.number().int(),
  quantity: z.number().optional(),
});
export const priceEstimateSchema = z.object({
  pricingRuleId: z.uuid(),
  lines: z.array(priceLineSchema),
  totalPaise: z.number().int(),
  isNight: z.boolean(),
  visitFeePaise: z.number().int(),
  cancellationFeePaise: z.number().int(),
  cancellationGraceS: z.number().int(),
  towingKm: z.number().optional(),
  distanceSource: z.enum(['ROUTED', 'APPROX']).optional(),
});
export type PriceEstimate = z.infer<typeof priceEstimateSchema>;

const pickupSchema = latLngSchema.extend({ accuracyM: z.number().min(0).max(5000).nullish() });
const dropoffSchema = latLngSchema.extend({ label: z.string().trim().min(2).max(120) });

export const estimateInputSchema = z.object({
  categoryCode: z.string().min(1).max(40),
  vehicleType: vehicleTypeSchema,
  pickup: pickupSchema,
  dropoff: dropoffSchema.nullish(),
});

export const createRequestSchema = estimateInputSchema.extend({
  vehicleId: z.uuid().nullish(),
  landmark: z.string().trim().max(200).nullish(),
  description: z.string().trim().max(500).nullish(),
  /** Required for guests; registered customers may omit it to use their profile. */
  contact: z
    .object({ name: z.string().trim().min(2).max(80), phoneE164: phoneE164Schema })
    .nullish(),
  consentVersion: z.string().min(1).max(20),
  /** The total the customer saw; creation fails if the price changed meanwhile. */
  acceptedTotalPaise: z.number().int().nonnegative(),
});
export type CreateRequestInput = z.infer<typeof createRequestSchema>;

export const requestStatusSchema = z.enum([
  'CREATED',
  'SEARCHING',
  'ASSIGNED',
  'NO_MECHANIC_FOUND',
  'CANCELLED_BY_CUSTOMER',
]);
export const bookingStatusSchema = z.enum([
  'ASSIGNED',
  'EN_ROUTE',
  'ARRIVED',
  'IN_SERVICE',
  'VEHICLE_LOADED',
  'IN_TRANSIT_TO_GARAGE',
  'DELIVERED',
  'COMPLETED',
  'CLOSED',
  'CANCELLED_BY_CUSTOMER',
  'CANCELLED_BY_MECHANIC',
  'CANCELLED_BY_ADMIN',
  'CUSTOMER_UNREACHABLE',
  'DISPUTED',
]);
export type BookingStatus = z.infer<typeof bookingStatusSchema>;

export const etaSchema = z.object({
  durationS: z.number().int(),
  distanceM: z.number().int(),
  source: z.enum(['ROUTED', 'APPROX']),
});

export const timelineEntrySchema = z.object({ status: z.string(), at: z.iso.datetime() });

export const bookingCustomerViewSchema = z.object({
  id: z.uuid(),
  status: bookingStatusSchema,
  kind: z.enum(['ROADSIDE', 'TOWING']),
  mechanic: z.object({
    displayName: z.string(),
    photoUrl: z.string().nullable(),
    phoneE164: z.string().nullable(),
    ownVehicleDesc: z.string().nullable(),
    ownVehicleReg: z.string().nullable(),
    ratingAvg: z.number(),
    ratingCount: z.number().int(),
    isSimulated: z.boolean(),
  }),
  /** Shown until service starts; the customer reads it to the mechanic. */
  startPin: z.string().nullable(),
  mechanicLocation: latLngSchema.extend({ at: z.iso.datetime() }).nullable(),
  eta: etaSchema.nullable(),
  cancellationFeePaise: z.number().int(),
  timeline: z.array(timelineEntrySchema),
  quotes: z.array(quoteViewSchema),
  payment: paymentViewSchema.nullable(),
  review: reviewViewSchema.nullable(),
});
export type BookingCustomerView = z.infer<typeof bookingCustomerViewSchema>;

export const requestViewSchema = z.object({
  id: z.uuid(),
  status: requestStatusSchema,
  isActive: z.boolean(),
  category: z.object({ code: z.string(), nameEn: z.string(), nameHi: z.string() }),
  vehicleType: vehicleTypeSchema,
  pickup: latLngSchema,
  landmark: z.string().nullable(),
  dropoff: latLngSchema.extend({ label: z.string() }).nullable(),
  estimate: priceEstimateSchema,
  createdAt: z.iso.datetime(),
  searchStartedAt: z.iso.datetime().nullable(),
  booking: bookingCustomerViewSchema.nullable(),
});
export type RequestView = z.infer<typeof requestViewSchema>;

export const createRequestResponseSchema = z.object({
  request: requestViewSchema,
  /** Returned once, for guests only. Store it on the device; it is never shown again. */
  guestToken: z.string().nullable(),
});

export const offerViewSchema = z.object({
  id: z.uuid(),
  expiresAt: z.iso.datetime(),
  serverNow: z.iso.datetime(),
  category: z.object({ code: z.string(), nameEn: z.string(), nameHi: z.string() }),
  vehicleType: vehicleTypeSchema,
  /** Snapped to a ~500 m grid: the exact pickup is revealed only after accepting. */
  approxPickup: latLngSchema,
  distanceM: z.number().int(),
  etaS: z.number().int(),
  etaSource: z.enum(['ROUTED', 'APPROX']),
  estEarningsPaise: z.number().int(),
  requiresTowing: z.boolean(),
});
export type OfferView = z.infer<typeof offerViewSchema>;

export const bookingEventSchema = z.enum([
  'START_TRAVEL',
  'ARRIVE',
  'START_TRANSIT',
  'DELIVER',
  'COMPLETE',
  'MARK_UNREACHABLE',
]);

export const bookingMechanicViewSchema = z.object({
  id: z.uuid(),
  status: bookingStatusSchema,
  kind: z.enum(['ROADSIDE', 'TOWING']),
  customer: z.object({ name: z.string(), phoneE164: z.string() }),
  pickup: latLngSchema,
  landmark: z.string().nullable(),
  description: z.string().nullable(),
  dropoff: latLngSchema.extend({ label: z.string() }).nullable(),
  category: z.object({ code: z.string(), nameEn: z.string(), nameHi: z.string() }),
  vehicleType: vehicleTypeSchema,
  vehicle: z
    .object({
      make: z.string(),
      model: z.string(),
      regNumber: z.string().nullable(),
      colour: z.string().nullable(),
    })
    .nullable(),
  estimate: priceEstimateSchema,
  pinAttemptsLeft: z.number().int(),
  pinLocked: z.boolean(),
  arrivedAt: z.iso.datetime().nullable(),
  /** Events the mechanic may fire now (PIN entry is separate). */
  allowedEvents: z.array(z.string()),
  timeline: z.array(timelineEntrySchema),
  isSimulated: z.boolean(),
  quotes: z.array(quoteViewSchema),
  payment: paymentViewSchema.nullable(),
});
export type BookingMechanicView = z.infer<typeof bookingMechanicViewSchema>;

export const transitionInputSchema = z.object({ event: bookingEventSchema });
export const pinInputSchema = z.object({ pin: z.string().regex(/^\d{4}$/) });
export const cancelInputSchema = z.object({ reason: z.string().trim().min(3).max(300) });
export const rejectOfferSchema = z.object({ reason: z.string().trim().max(200).nullish() });
