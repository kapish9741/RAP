import { pgEnum } from 'drizzle-orm/pg-core';

import { locales, roles } from '@roadside/contracts/codes';

export const userRole = pgEnum('user_role', roles);
export const locale = pgEnum('locale', locales);
export const vehicleType = pgEnum('vehicle_type', ['BIKE', 'CAR']);
export const verificationStatus = pgEnum('verification_status', [
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
]);
export const documentKind = pgEnum('document_kind', [
  'ID_PROOF',
  'DRIVING_LICENSE',
  'VEHICLE_RC',
  'SHOP_PHOTO',
  'OTHER',
]);
export const documentReviewStatus = pgEnum('document_review_status', [
  'PENDING',
  'ACCEPTED',
  'REJECTED',
]);
export const presenceEndReason = pgEnum('presence_end_reason', [
  'MANUAL',
  'TTL_EXPIRED',
  'ADMIN',
  'SUSPENDED',
]);
export const locationFlagKind = pgEnum('location_flag_kind', [
  'TELEPORT',
  'LOW_ACCURACY',
  'OUT_OF_REGION',
  'CLOCK_SKEW',
]);
export const requestStatus = pgEnum('request_status', [
  'CREATED',
  'SEARCHING',
  'ASSIGNED',
  'NO_MECHANIC_FOUND',
  'CANCELLED_BY_CUSTOMER',
]);
export const offerStatus = pgEnum('offer_status', [
  'PENDING',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'SUPERSEDED',
]);
export const bookingKind = pgEnum('booking_kind', ['ROADSIDE', 'TOWING']);
export const bookingStatus = pgEnum('booking_status', [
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
export const actorType = pgEnum('actor_type', ['USER', 'GUEST', 'SYSTEM', 'ADMIN']);
export const etaSource = pgEnum('eta_source', ['ROUTED', 'APPROX']);
export const idempotencyStatus = pgEnum('idempotency_status', ['IN_PROGRESS', 'DONE']);
