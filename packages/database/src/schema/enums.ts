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
