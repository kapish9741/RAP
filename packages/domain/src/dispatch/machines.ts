import { defineMachine } from '../machine/machine.js';

export type Actor = 'CUSTOMER' | 'GUEST' | 'MECHANIC' | 'ADMIN' | 'SYSTEM';

export type RequestStatus =
  'CREATED' | 'SEARCHING' | 'ASSIGNED' | 'NO_MECHANIC_FOUND' | 'CANCELLED_BY_CUSTOMER';
export type RequestEvent =
  'START_SEARCH' | 'ASSIGN' | 'EXHAUST' | 'CANCEL' | 'REDISPATCH' | 'RETRY';

/** Service request lifecycle (architecture §4.1). */
export const requestMachine = defineMachine<RequestStatus, RequestEvent, Actor>('service_request', [
  { event: 'START_SEARCH', from: ['CREATED'], to: 'SEARCHING', actors: ['SYSTEM'] },
  { event: 'ASSIGN', from: ['SEARCHING'], to: 'ASSIGNED', actors: ['MECHANIC', 'ADMIN'] },
  { event: 'ASSIGN', from: ['NO_MECHANIC_FOUND'], to: 'ASSIGNED', actors: ['ADMIN'] },
  { event: 'EXHAUST', from: ['SEARCHING'], to: 'NO_MECHANIC_FOUND', actors: ['SYSTEM'] },
  {
    event: 'CANCEL',
    from: ['CREATED', 'SEARCHING', 'NO_MECHANIC_FOUND'],
    to: 'CANCELLED_BY_CUSTOMER',
    actors: ['CUSTOMER', 'GUEST'],
  },
  { event: 'REDISPATCH', from: ['ASSIGNED'], to: 'SEARCHING', actors: ['SYSTEM', 'ADMIN'] },
  { event: 'RETRY', from: ['NO_MECHANIC_FOUND'], to: 'SEARCHING', actors: ['CUSTOMER', 'GUEST'] },
]);

export type OfferStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'SUPERSEDED';
export type OfferEvent = 'ACCEPT' | 'REJECT' | 'EXPIRE' | 'SUPERSEDE';

export const offerMachine = defineMachine<OfferStatus, OfferEvent, Actor>('dispatch_offer', [
  { event: 'ACCEPT', from: ['PENDING'], to: 'ACCEPTED', actors: ['MECHANIC'] },
  { event: 'REJECT', from: ['PENDING'], to: 'REJECTED', actors: ['MECHANIC'] },
  { event: 'EXPIRE', from: ['PENDING'], to: 'EXPIRED', actors: ['SYSTEM'] },
  { event: 'SUPERSEDE', from: ['PENDING'], to: 'SUPERSEDED', actors: ['SYSTEM'] },
]);

export type BookingStatus =
  | 'ASSIGNED'
  | 'EN_ROUTE'
  | 'ARRIVED'
  | 'IN_SERVICE'
  | 'VEHICLE_LOADED'
  | 'IN_TRANSIT_TO_GARAGE'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'CLOSED'
  | 'CANCELLED_BY_CUSTOMER'
  | 'CANCELLED_BY_MECHANIC'
  | 'CANCELLED_BY_ADMIN'
  | 'CUSTOMER_UNREACHABLE'
  | 'DISPUTED';

export type BookingEvent =
  | 'START_TRAVEL'
  | 'ARRIVE'
  | 'START_SERVICE'
  | 'LOAD_VEHICLE'
  | 'START_TRANSIT'
  | 'DELIVER'
  | 'COMPLETE'
  | 'CLOSE'
  | 'DISPUTE'
  | 'RESOLVE_DISPUTE'
  | 'CANCEL_BY_CUSTOMER'
  | 'CANCEL_BY_MECHANIC'
  | 'CANCEL_BY_ADMIN'
  | 'MARK_UNREACHABLE';

export const ACTIVE_BOOKING_STATUSES: readonly BookingStatus[] = [
  'ASSIGNED',
  'EN_ROUTE',
  'ARRIVED',
  'IN_SERVICE',
  'VEHICLE_LOADED',
  'IN_TRANSIT_TO_GARAGE',
  'DELIVERED',
];
export const TERMINAL_BOOKING_STATUSES: readonly BookingStatus[] = [
  'CLOSED',
  'CANCELLED_BY_CUSTOMER',
  'CANCELLED_BY_MECHANIC',
  'CANCELLED_BY_ADMIN',
  'CUSTOMER_UNREACHABLE',
];

const beforeService: BookingStatus[] = ['ASSIGNED', 'EN_ROUTE', 'ARRIVED'];

/**
 * Booking lifecycle with towing steps (architecture §4.3). Data guards (PIN, distance, wait
 * time, booking kind) are checked by the caller with the functions in booking/rules.ts.
 */
export const bookingMachine = defineMachine<BookingStatus, BookingEvent, Actor>('booking', [
  { event: 'START_TRAVEL', from: ['ASSIGNED'], to: 'EN_ROUTE', actors: ['MECHANIC'] },
  { event: 'ARRIVE', from: ['EN_ROUTE'], to: 'ARRIVED', actors: ['MECHANIC'] },
  { event: 'START_SERVICE', from: ['ARRIVED'], to: 'IN_SERVICE', actors: ['MECHANIC'] },
  { event: 'LOAD_VEHICLE', from: ['ARRIVED'], to: 'VEHICLE_LOADED', actors: ['MECHANIC'] },
  { event: 'LOAD_VEHICLE', from: ['IN_SERVICE'], to: 'VEHICLE_LOADED', actors: ['SYSTEM'] },
  {
    event: 'START_TRANSIT',
    from: ['VEHICLE_LOADED'],
    to: 'IN_TRANSIT_TO_GARAGE',
    actors: ['MECHANIC'],
  },
  { event: 'DELIVER', from: ['IN_TRANSIT_TO_GARAGE'], to: 'DELIVERED', actors: ['MECHANIC'] },
  { event: 'COMPLETE', from: ['IN_SERVICE', 'DELIVERED'], to: 'COMPLETED', actors: ['MECHANIC'] },
  // The customer rejected a quote and chose to pay the visit fee and end (architecture §4.4).
  { event: 'COMPLETE', from: ['IN_SERVICE'], to: 'COMPLETED', actors: ['SYSTEM'] },
  { event: 'CLOSE', from: ['COMPLETED'], to: 'CLOSED', actors: ['SYSTEM'] },
  {
    event: 'DISPUTE',
    from: ['COMPLETED'],
    to: 'DISPUTED',
    actors: ['CUSTOMER', 'GUEST', 'MECHANIC'],
  },
  { event: 'RESOLVE_DISPUTE', from: ['DISPUTED'], to: 'CLOSED', actors: ['ADMIN'] },
  {
    event: 'CANCEL_BY_CUSTOMER',
    from: beforeService,
    to: 'CANCELLED_BY_CUSTOMER',
    actors: ['CUSTOMER', 'GUEST'],
  },
  {
    event: 'CANCEL_BY_MECHANIC',
    from: beforeService,
    to: 'CANCELLED_BY_MECHANIC',
    actors: ['MECHANIC'],
  },
  {
    event: 'CANCEL_BY_ADMIN',
    from: [...ACTIVE_BOOKING_STATUSES, 'COMPLETED', 'DISPUTED'],
    to: 'CANCELLED_BY_ADMIN',
    actors: ['ADMIN'],
  },
  {
    event: 'MARK_UNREACHABLE',
    from: ['ARRIVED'],
    to: 'CUSTOMER_UNREACHABLE',
    actors: ['MECHANIC'],
  },
]);

export function isActiveBooking(status: BookingStatus): boolean {
  return ACTIVE_BOOKING_STATUSES.includes(status);
}
