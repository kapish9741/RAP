import { z } from 'zod';

import { vehicleTypeSchema } from './customers.js';

const paise = z.number().int().nonnegative();

export const quoteItemInputSchema = z.object({
  kind: z.enum(['PART', 'LABOUR', 'OTHER']),
  description: z.string().trim().min(2).max(120),
  quantity: z.number().int().min(1).max(100),
  unitPricePaise: paise.max(10_000_000),
});
export const submitQuoteSchema = z.object({
  items: z.array(quoteItemInputSchema).min(1).max(20),
  note: z.string().trim().max(300).nullish(),
});

export const quoteViewSchema = z.object({
  id: z.uuid(),
  versionNo: z.number().int(),
  status: z.enum(['SUBMITTED', 'APPROVED', 'REJECTED', 'EXPIRED', 'WITHDRAWN']),
  items: z.array(quoteItemInputSchema.extend({ lineTotalPaise: paise })),
  totalPaise: paise,
  note: z.string().nullable(),
  expiresAt: z.iso.datetime(),
  rejectionOutcome: z.enum(['VISIT_FEE_ONLY', 'CONVERT_TO_TOWING']).nullable(),
});
export type QuoteView = z.infer<typeof quoteViewSchema>;

/**
 * The customer's answer. Rejecting means choosing what happens next (architecture §4.4): pay the
 * visit fee and end, or end here and request a tow.
 */
export const respondQuoteSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('APPROVE') }),
  z.object({
    decision: z.literal('REJECT'),
    outcome: z.enum(['VISIT_FEE_ONLY', 'CONVERT_TO_TOWING']),
  }),
]);

export const billLineSchema = z.object({
  code: z.enum(['BASE', 'NIGHT_SURCHARGE', 'TOWING_DISTANCE', 'VISIT_FEE', 'QUOTE']),
  description: z.string().optional(),
  amountPaise: z.number().int(),
  quantity: z.number().optional(),
});

export const paymentViewSchema = z.object({
  id: z.uuid(),
  status: z.enum([
    'PENDING',
    'RECORDED_BY_MECHANIC',
    'CONFIRMED_BY_CUSTOMER',
    'SETTLED',
    'DISPUTED',
    'PROCESSING',
    'SUCCEEDED',
    'FAILED',
    'REFUNDED',
  ]),
  method: z.enum(['CASH', 'UPI', 'ONLINE']).nullable(),
  amountPaise: paise,
  recordedAmountPaise: paise.nullable(),
  lines: z.array(billLineSchema),
  upiReference: z.string().nullable(),
  autoConfirmed: z.boolean(),
});
export type PaymentView = z.infer<typeof paymentViewSchema>;

export const recordPaymentSchema = z.object({
  method: z.enum(['CASH', 'UPI']),
  amountPaise: paise,
  upiReference: z.string().trim().max(40).nullish(),
});

export const reviewInputSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).nullish(),
});
export const reviewViewSchema = z.object({
  rating: z.number().int(),
  comment: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export const complaintCategories = [
  'OVERCHARGED',
  'NO_SHOW',
  'BEHAVIOUR',
  'QUALITY',
  'PAYMENT',
  'SAFETY',
  'OTHER',
] as const;
export const complaintInputSchema = z.object({
  category: z.enum(complaintCategories),
  description: z.string().trim().min(10).max(1000),
});
export const complaintViewSchema = z.object({
  id: z.uuid(),
  bookingId: z.uuid().nullable(),
  category: z.string(),
  description: z.string(),
  status: z.enum(['OPEN', 'IN_REVIEW', 'RESOLVED', 'REJECTED']),
  resolution: z.string().nullable(),
  raisedBy: z.enum(['CUSTOMER', 'GUEST', 'MECHANIC']),
  createdAt: z.iso.datetime(),
});
export type ComplaintView = z.infer<typeof complaintViewSchema>;
export const resolveComplaintSchema = z.object({
  status: z.enum(['IN_REVIEW', 'RESOLVED', 'REJECTED']),
  resolution: z.string().trim().min(3).max(1000).nullish(),
});

export const ledgerViewSchema = z.object({
  /** Positive: the mechanic owes the platform. */
  balancePaise: z.number().int(),
  earnings: z.object({ jobs: z.number().int(), totalPaise: paise, last30DaysPaise: paise }),
  entries: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(['COMMISSION_DUE', 'CANCELLATION_FEE_SHARE', 'SETTLEMENT', 'ADJUSTMENT']),
      amountPaise: z.number().int(),
      memo: z.string().nullable(),
      bookingId: z.uuid().nullable(),
      createdAt: z.iso.datetime(),
    }),
  ),
});
export type LedgerView = z.infer<typeof ledgerViewSchema>;
export const settlementInputSchema = z.object({
  kind: z.enum(['SETTLEMENT', 'ADJUSTMENT']),
  amountPaise: z
    .number()
    .int()
    .refine((v) => v !== 0, 'Amount cannot be zero'),
  memo: z.string().trim().min(3).max(300),
});

export const pricingRuleViewSchema = z.object({
  id: z.uuid(),
  categoryCode: z.string(),
  categoryNameEn: z.string(),
  vehicleType: vehicleTypeSchema,
  baseFeePaise: paise,
  visitFeePaise: paise,
  perKmPaise: paise,
  includedKm: z.number().int(),
  nightSurchargeBps: z.number().int(),
  cancellationFeePaise: paise,
  cancellationGraceS: z.number().int(),
  commissionBps: z.number().int(),
  effectiveFrom: z.iso.datetime(),
});
export type PricingRuleView = z.infer<typeof pricingRuleViewSchema>;
export const pricingRuleInputSchema = z
  .object({
    baseFeePaise: paise.max(10_000_000),
    visitFeePaise: paise.max(10_000_000),
    perKmPaise: paise.max(1_000_000),
    includedKm: z.number().int().min(0).max(100),
    nightSurchargeBps: z.number().int().min(0).max(10_000),
    cancellationFeePaise: paise.max(1_000_000),
    cancellationGraceS: z.number().int().min(0).max(3600),
    commissionBps: z.number().int().min(0).max(5000),
  })
  .refine((r) => r.visitFeePaise <= r.baseFeePaise, {
    message: 'Visit fee cannot exceed the base fee',
    path: ['visitFeePaise'],
  });
