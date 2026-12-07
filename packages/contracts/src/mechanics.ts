import { z } from 'zod';

import { phoneE164Schema } from './common.js';
import { vehicleTypeSchema } from './customers.js';
import { latLngSchema } from './geo.js';

export const verificationStatusSchema = z.enum([
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
]);
export const documentKindSchema = z.enum([
  'ID_PROOF',
  'DRIVING_LICENSE',
  'VEHICLE_RC',
  'SHOP_PHOTO',
  'OTHER',
]);
export const documentReviewStatusSchema = z.enum(['PENDING', 'ACCEPTED', 'REJECTED']);
export type DocumentKind = z.infer<typeof documentKindSchema>;

export const referenceItemSchema = z.object({
  code: z.string(),
  nameEn: z.string(),
  nameHi: z.string(),
});
export const referenceDataSchema = z.object({
  skills: z.array(referenceItemSchema),
  equipment: z.array(referenceItemSchema),
});
export type ReferenceData = z.infer<typeof referenceDataSchema>;

export const mechanicIdentityInputSchema = z.object({
  displayName: z.string().trim().min(2).max(80),
  phoneE164: phoneE164Schema,
  ownVehicleDesc: z.string().trim().max(80).nullish(),
  ownVehicleReg: z.string().trim().max(20).nullish(),
  /** Only the last four digits are accepted; the full Aadhaar number is never sent or stored. */
  aadhaarLast4: z
    .string()
    .regex(/^\d{4}$/)
    .nullish(),
});

export const mechanicOperationalInputSchema = z.object({
  baseLocation: latLngSchema,
  serviceRadiusM: z.number().int().min(1000).max(30000),
});

export const mechanicCapabilitiesInputSchema = z.object({
  skills: z.array(z.string().min(1)).max(20),
  equipment: z.array(z.string().min(1)).max(30),
  vehicleTypes: z.array(vehicleTypeSchema).min(1).max(2),
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
export const availabilitySlotSchema = z
  .object({ dayOfWeek: z.number().int().min(0).max(6), start: hhmm, end: hhmm })
  .refine((s) => s.start < s.end, { message: 'Start must be before end', path: ['end'] });
export const availabilityInputSchema = z.object({ slots: z.array(availabilitySlotSchema).max(21) });

export const mechanicDocumentSchema = z.object({
  id: z.uuid(),
  kind: documentKindSchema,
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  reviewStatus: documentReviewStatusSchema,
  createdAt: z.iso.datetime(),
});
export type MechanicDocument = z.infer<typeof mechanicDocumentSchema>;

export const onboardingGapSchema = z.enum([
  'DISPLAY_NAME',
  'PHONE',
  'PHOTO',
  'BASE_LOCATION',
  'VEHICLE_TYPES',
  'SKILLS',
  'DOC_ID_PROOF',
  'DOC_DRIVING_LICENSE',
]);

export const mechanicProfileSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  phoneE164: z.string().nullable(),
  photoUrl: z.string().nullable(),
  verificationStatus: verificationStatusSchema,
  rejectionReason: z.string().nullable(),
  aadhaarMasked: z.string().nullable(),
  ownVehicleDesc: z.string().nullable(),
  ownVehicleReg: z.string().nullable(),
  baseLocation: latLngSchema.nullable(),
  serviceRadiusM: z.number().int(),
  skills: z.array(z.string()),
  equipment: z.array(z.string()),
  vehicleTypes: z.array(vehicleTypeSchema),
  availability: z.array(availabilitySlotSchema),
  documents: z.array(mechanicDocumentSchema),
  gaps: z.array(onboardingGapSchema),
  submittedAt: z.iso.datetime().nullable(),
  ratingAvg: z.number(),
  ratingCount: z.number().int(),
});
export type MechanicProfile = z.infer<typeof mechanicProfileSchema>;

export const verificationQueueItemSchema = z.object({
  mechanicId: z.uuid(),
  displayName: z.string(),
  email: z.string(),
  phoneE164: z.string().nullable(),
  verificationStatus: verificationStatusSchema,
  submittedAt: z.iso.datetime().nullable(),
  documentCount: z.number().int(),
  isSimulated: z.boolean(),
});
export type VerificationQueueItem = z.infer<typeof verificationQueueItemSchema>;

export const adminMechanicDetailSchema = mechanicProfileSchema.extend({
  email: z.string(),
  userId: z.uuid(),
  reviewedAt: z.iso.datetime().nullable(),
  isFlagged: z.boolean(),
  isSimulated: z.boolean(),
});
export type AdminMechanicDetail = z.infer<typeof adminMechanicDetailSchema>;

export const verificationDecisionSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export const signedUrlSchema = z.object({ url: z.url(), expiresInSeconds: z.number().int() });

export const auditLogEntrySchema = z.object({
  id: z.uuid(),
  actorUserId: z.uuid().nullable(),
  actorRole: z.string(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.uuid().nullable(),
  before: z.unknown(),
  after: z.unknown(),
  createdAt: z.iso.datetime(),
});
export type AuditLogEntry = z.infer<typeof auditLogEntrySchema>;

export const pageSchema = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });
