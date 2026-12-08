import { describe, expect, it } from 'vitest';

import {
  bookingMachine,
  isActiveBooking,
  offerMachine,
  requestMachine,
  type BookingStatus,
} from './machines.js';
import { bayesianRating, rankCandidates, scoreCandidate, type RankingInput } from './ranking.js';
import { DEFAULT_DISPATCH_SETTINGS, nextRadiusIndex } from './settings.js';

describe('request machine', () => {
  it('runs created → searching → assigned, and re-dispatches after a mechanic cancels', () => {
    expect(requestMachine.next('CREATED', 'START_SEARCH', 'SYSTEM')).toBe('SEARCHING');
    expect(requestMachine.next('SEARCHING', 'ASSIGN', 'MECHANIC')).toBe('ASSIGNED');
    expect(requestMachine.next('ASSIGNED', 'REDISPATCH', 'SYSTEM')).toBe('SEARCHING');
  });

  it('lets customers cancel before assignment but not after', () => {
    expect(requestMachine.can('SEARCHING', 'CANCEL', 'GUEST')).toBe(true);
    expect(requestMachine.can('ASSIGNED', 'CANCEL', 'CUSTOMER')).toBe(false);
  });

  it('only allows admins to assign after no mechanic was found', () => {
    expect(requestMachine.can('NO_MECHANIC_FOUND', 'ASSIGN', 'MECHANIC')).toBe(false);
    expect(requestMachine.can('NO_MECHANIC_FOUND', 'ASSIGN', 'ADMIN')).toBe(true);
    expect(requestMachine.next('NO_MECHANIC_FOUND', 'RETRY', 'CUSTOMER')).toBe('SEARCHING');
  });
});

describe('offer machine', () => {
  it('only resolves pending offers', () => {
    expect(offerMachine.next('PENDING', 'ACCEPT', 'MECHANIC')).toBe('ACCEPTED');
    expect(offerMachine.can('EXPIRED', 'ACCEPT', 'MECHANIC')).toBe(false);
    expect(offerMachine.can('PENDING', 'SUPERSEDE', 'MECHANIC')).toBe(false);
  });
});

describe('booking machine', () => {
  const run = (
    events: Parameters<typeof bookingMachine.next>[1][],
    actor: 'MECHANIC' | 'SYSTEM' = 'MECHANIC',
  ) => events.reduce<BookingStatus>((s, e) => bookingMachine.next(s, e, actor), 'ASSIGNED');

  it('covers the roadside path', () => {
    expect(run(['START_TRAVEL', 'ARRIVE', 'START_SERVICE', 'COMPLETE'])).toBe('COMPLETED');
  });

  it('covers the towing path', () => {
    expect(
      run(['START_TRAVEL', 'ARRIVE', 'LOAD_VEHICLE', 'START_TRANSIT', 'DELIVER', 'COMPLETE']),
    ).toBe('COMPLETED');
  });

  it('converts an in-service roadside job to towing only via the system (approved tow quote)', () => {
    expect(bookingMachine.can('IN_SERVICE', 'LOAD_VEHICLE', 'MECHANIC')).toBe(false);
    expect(bookingMachine.next('IN_SERVICE', 'LOAD_VEHICLE', 'SYSTEM')).toBe('VEHICLE_LOADED');
  });

  it('stops customer and mechanic cancellations once service has started', () => {
    expect(bookingMachine.can('EN_ROUTE', 'CANCEL_BY_CUSTOMER', 'GUEST')).toBe(true);
    expect(bookingMachine.can('IN_SERVICE', 'CANCEL_BY_CUSTOMER', 'CUSTOMER')).toBe(false);
    expect(bookingMachine.can('IN_SERVICE', 'CANCEL_BY_MECHANIC', 'MECHANIC')).toBe(false);
    expect(bookingMachine.can('IN_SERVICE', 'CANCEL_BY_ADMIN', 'ADMIN')).toBe(true);
  });

  it('never lets a customer move the booking forward', () => {
    for (const e of ['START_TRAVEL', 'ARRIVE', 'START_SERVICE', 'COMPLETE'] as const) {
      expect(bookingMachine.can('ASSIGNED', e, 'CUSTOMER')).toBe(false);
    }
  });

  it('knows which statuses tie up the mechanic', () => {
    expect(isActiveBooking('IN_TRANSIT_TO_GARAGE')).toBe(true);
    expect(isActiveBooking('COMPLETED')).toBe(false);
  });
});

const candidate = (over: Partial<RankingInput>): RankingInput => ({
  mechanicId: 'm',
  distanceM: 1000,
  etaS: 300,
  etaSource: 'ROUTED',
  ratingAvg: 4.5,
  ratingCount: 10,
  acceptanceRate: 0.8,
  assignmentsLast24h: 0,
  isFlagged: false,
  ...over,
});

describe('ranking', () => {
  it('prefers the nearer ETA when everything else is equal', () => {
    const ranked = rankCandidates([
      candidate({ mechanicId: 'slow', etaS: 900 }),
      candidate({ mechanicId: 'fast', etaS: 300 }),
    ]);
    expect(ranked.map((r) => r.mechanicId)).toEqual(['fast', 'slow']);
  });

  it('spreads work: a mechanic with many recent jobs loses a close race', () => {
    const busy = candidate({ mechanicId: 'busy', etaS: 300, assignmentsLast24h: 5 });
    const idle = candidate({ mechanicId: 'idle', etaS: 360, assignmentsLast24h: 0 });
    expect(rankCandidates([busy, idle])[0]!.mechanicId).toBe('idle');
  });

  it('penalises approximate ETAs and flagged mechanics', () => {
    expect(scoreCandidate(candidate({ etaSource: 'APPROX' }))).toBeGreaterThan(
      scoreCandidate(candidate({})),
    );
    expect(scoreCandidate(candidate({ isFlagged: true }))).toBeGreaterThan(
      scoreCandidate(candidate({})),
    );
  });

  it('is deterministic on ties (distance, then id)', () => {
    const ranked = rankCandidates([candidate({ mechanicId: 'b' }), candidate({ mechanicId: 'a' })]);
    expect(ranked.map((r) => r.mechanicId)).toEqual(['a', 'b']);
  });

  it('uses a Bayesian prior so one 5-star review does not beat a long record', () => {
    expect(bayesianRating(5, 1)).toBeLessThan(bayesianRating(4.9, 100));
    expect(bayesianRating(0, 0)).toBe(4.5);
  });
});

describe('nextRadiusIndex', () => {
  it('stays at a radius until its batches are used, then widens, then gives up', () => {
    const s = DEFAULT_DISPATCH_SETTINGS;
    expect(nextRadiusIndex(0, 1, s)).toBe(0);
    expect(nextRadiusIndex(0, 2, s)).toBe(1);
    expect(nextRadiusIndex(3, 2, s)).toBeNull();
  });
});
