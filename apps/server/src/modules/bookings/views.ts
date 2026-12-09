import type { Redis } from 'ioredis';

import type {
  BookingCustomerView,
  BookingMechanicView,
  OfferView,
  PriceEstimate,
} from '@roadside/contracts';
import {
  LOCATION_SHARING_STATUSES,
  PIN_MAX_ATTEMPTS,
  bookingMachine,
  roundDistanceM,
  snapToGrid,
  type BookingStatus,
} from '@roadside/domain';
import { asc, eq, schema, type Database } from '@roadside/database';
import type { RoutingProvider } from '@roadside/geospatial';
import type { Storage } from '@roadside/storage';

import { paymentFor, quotesFor, reviewFor } from '../money/views.js';

export interface BookingViewDeps {
  db: Database;
  redis: Redis;
  routing: RoutingProvider;
  storage: Storage;
}

type BookingRow = typeof schema.bookings.$inferSelect;
type RequestRow = typeof schema.serviceRequests.$inferSelect;

/** Statuses before service starts, when the customer needs the PIN on screen. */
const PIN_VISIBLE: readonly BookingStatus[] = ['ASSIGNED', 'EN_ROUTE', 'ARRIVED'];
/** ETA is meaningful only while the mechanic is heading to the pickup. */
const ETA_VISIBLE: readonly BookingStatus[] = ['ASSIGNED', 'EN_ROUTE'];

async function timeline(db: Database, bookingId: string) {
  const events = await db
    .select({ status: schema.bookingEvents.toStatus, at: schema.bookingEvents.createdAt })
    .from(schema.bookingEvents)
    .where(eq(schema.bookingEvents.bookingId, bookingId))
    .orderBy(asc(schema.bookingEvents.createdAt));
  return events.map((e) => ({ status: e.status, at: e.at.toISOString() }));
}

export async function mechanicLivePosition(redis: Redis, mechanicId: string) {
  const raw = await redis.get(`p:${mechanicId}`).catch(() => null);
  if (!raw) return null;
  const v = JSON.parse(raw) as { lat: number; lng: number; acc: number; serverTs: number };
  return { lat: v.lat, lng: v.lng, accuracyM: v.acc, at: new Date(v.serverTs).toISOString() };
}

export async function customerBookingView(
  deps: BookingViewDeps,
  booking: BookingRow,
  request: RequestRow,
): Promise<BookingCustomerView> {
  const [mechanic] = await deps.db
    .select()
    .from(schema.mechanicProfiles)
    .where(eq(schema.mechanicProfiles.id, booking.mechanicId));
  // Live location is shared only during the job and stops when it ends (privacy, §6.7).
  const sharing = LOCATION_SHARING_STATUSES.includes(booking.status);
  const live = sharing ? await mechanicLivePosition(deps.redis, booking.mechanicId) : null;
  let eta: BookingCustomerView['eta'] = null;
  if (live && ETA_VISIBLE.includes(booking.status)) {
    const [e] = await deps.routing.etas([live], request.pickupLocation);
    if (e) eta = { durationS: e.durationS, distanceM: e.distanceM, source: e.source };
  }
  return {
    id: booking.id,
    status: booking.status,
    kind: booking.kind,
    mechanic: {
      displayName: mechanic!.displayName,
      photoUrl: mechanic!.photoKey ? deps.storage.publicUrl(mechanic!.photoKey) : null,
      phoneE164: mechanic!.phoneE164,
      ownVehicleDesc: mechanic!.ownVehicleDesc,
      ownVehicleReg: mechanic!.ownVehicleReg,
      ratingAvg: Number(mechanic!.ratingAvg),
      ratingCount: mechanic!.ratingCount,
      isSimulated: mechanic!.isSimulated,
    },
    startPin: PIN_VISIBLE.includes(booking.status) ? booking.startPin : null,
    mechanicLocation: live ? { lat: live.lat, lng: live.lng, at: live.at } : null,
    eta,
    cancellationFeePaise: booking.cancellationFeePaise,
    timeline: await timeline(deps.db, booking.id),
    quotes: await quotesFor(deps.db, booking.id),
    payment: await paymentFor(deps.db, booking.id),
    review: await reviewFor(deps.db, booking.id),
  };
}

export async function mechanicBookingView(
  deps: BookingViewDeps,
  booking: BookingRow,
  request: RequestRow,
): Promise<BookingMechanicView> {
  const [category] = await deps.db
    .select()
    .from(schema.serviceCategories)
    .where(eq(schema.serviceCategories.id, request.categoryId));
  const [vehicle] = request.vehicleId
    ? await deps.db.select().from(schema.vehicles).where(eq(schema.vehicles.id, request.vehicleId))
    : [];
  const allowed = bookingMachine
    .allowedEvents(booking.status, 'MECHANIC')
    // PIN entry is its own endpoint; cancellation is a separate action in the UI.
    .filter(
      (e) =>
        e !== 'START_SERVICE' &&
        e !== 'LOAD_VEHICLE' &&
        e !== 'CANCEL_BY_MECHANIC' &&
        e !== 'DISPUTE',
    )
    // Towing bookings skip IN_SERVICE; roadside ones never transit to a garage.
    .filter((e) => (booking.kind === 'TOWING' ? true : e !== 'START_TRANSIT' && e !== 'DELIVER'));
  return {
    id: booking.id,
    status: booking.status,
    kind: booking.kind,
    customer: { name: request.contactName, phoneE164: request.contactPhoneE164 },
    pickup: request.pickupLocation,
    landmark: request.landmark,
    description: request.description,
    dropoff: request.dropoffLocation
      ? { ...request.dropoffLocation, label: request.dropoffLabel ?? '' }
      : null,
    category: { code: category!.code, nameEn: category!.nameEn, nameHi: category!.nameHi },
    vehicleType: request.vehicleType,
    vehicle: vehicle
      ? {
          make: vehicle.make,
          model: vehicle.model,
          regNumber: vehicle.regNumber,
          colour: vehicle.colour,
        }
      : null,
    estimate: request.priceEstimate as PriceEstimate,
    pinAttemptsLeft: Math.max(0, PIN_MAX_ATTEMPTS - booking.pinAttempts),
    pinLocked: booking.pinLockedAt !== null,
    arrivedAt: booking.arrivedAt?.toISOString() ?? null,
    allowedEvents: allowed,
    timeline: await timeline(deps.db, booking.id),
    isSimulated: booking.isSimulated,
    quotes: await quotesFor(deps.db, booking.id),
    payment: await paymentFor(deps.db, booking.id),
  };
}

/** What a mechanic sees before accepting: approximate place and rounded distance only. */
export function offerView(
  offer: typeof schema.dispatchOffers.$inferSelect,
  request: RequestRow,
  category: typeof schema.serviceCategories.$inferSelect,
): OfferView {
  return {
    id: offer.id,
    expiresAt: offer.expiresAt.toISOString(),
    serverNow: new Date().toISOString(),
    category: { code: category.code, nameEn: category.nameEn, nameHi: category.nameHi },
    vehicleType: request.vehicleType,
    approxPickup: snapToGrid(request.pickupLocation),
    distanceM: roundDistanceM(offer.distanceM),
    etaS: offer.etaS,
    etaSource: offer.etaSource,
    estEarningsPaise: offer.estEarningsPaise,
    requiresTowing: category.requiresTowing,
  };
}
