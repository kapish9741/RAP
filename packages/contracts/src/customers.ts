import { z } from 'zod';

import { localeSchema, phoneE164Schema } from './common.js';

export const vehicleTypes = ['BIKE', 'CAR'] as const;
export const vehicleTypeSchema = z.enum(vehicleTypes);
export type VehicleType = z.infer<typeof vehicleTypeSchema>;

/** Indian registration numbers, normalised: upper case, no spaces or dashes (e.g. HR10AB1234). */
export const regNumberSchema = z
  .string()
  .transform((v) => v.toUpperCase().replace(/[\s-]/g, ''))
  .pipe(
    z
      .string()
      .regex(
        /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}$|^\d{2}BH\d{4}[A-Z]{1,2}$/,
        'Invalid registration number',
      ),
  );

export const vehicleInputSchema = z.object({
  vehicleType: vehicleTypeSchema,
  make: z.string().trim().min(1).max(40),
  model: z.string().trim().min(1).max(40),
  regNumber: regNumberSchema.nullish(),
  colour: z.string().trim().max(30).nullish(),
});
export type VehicleInput = z.infer<typeof vehicleInputSchema>;

export const vehicleSchema = vehicleInputSchema.extend({
  id: z.uuid(),
  regNumber: z.string().nullable(),
  colour: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type Vehicle = z.infer<typeof vehicleSchema>;

export const customerProfileSchema = z.object({
  name: z.string(),
  email: z.email(),
  phoneE164: phoneE164Schema.nullable(),
  preferredLocale: localeSchema,
  consentVersion: z.string().nullable(),
});
export type CustomerProfile = z.infer<typeof customerProfileSchema>;

export const updateCustomerProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  phoneE164: phoneE164Schema.nullable().optional(),
  preferredLocale: localeSchema.optional(),
  /** Sent when the user accepts the current privacy notice. */
  acceptConsentVersion: z.string().min(1).max(20).optional(),
});
