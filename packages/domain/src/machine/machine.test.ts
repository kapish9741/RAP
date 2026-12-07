import { describe, expect, it } from 'vitest';

import { TransitionError, defineMachine } from './machine.js';

const door = defineMachine<
  'OPEN' | 'CLOSED' | 'LOCKED',
  'CLOSE' | 'LOCK' | 'OPEN',
  'OWNER' | 'GUEST'
>('door', [
  { event: 'CLOSE', from: ['OPEN'], to: 'CLOSED', actors: ['OWNER', 'GUEST'] },
  { event: 'LOCK', from: ['CLOSED'], to: 'LOCKED', actors: ['OWNER'] },
  { event: 'OPEN', from: ['CLOSED'], to: 'OPEN', actors: ['OWNER', 'GUEST'] },
]);

describe('defineMachine', () => {
  it('returns the next state for an allowed transition', () => {
    expect(door.next('OPEN', 'CLOSE', 'GUEST')).toBe('CLOSED');
  });

  it('throws TransitionError for a wrong state or actor', () => {
    expect(() => door.next('OPEN', 'LOCK', 'OWNER')).toThrow(TransitionError);
    expect(() => door.next('CLOSED', 'LOCK', 'GUEST')).toThrow(TransitionError);
  });

  it('lists allowed events per actor', () => {
    expect(door.allowedEvents('CLOSED', 'OWNER').sort()).toEqual(['LOCK', 'OPEN']);
    expect(door.allowedEvents('CLOSED', 'GUEST')).toEqual(['OPEN']);
    expect(door.allowedEvents('LOCKED', 'OWNER')).toEqual([]);
  });
});
