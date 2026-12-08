import { describe, expect, it } from 'vitest';

import { pushMessage } from './messages.js';
import { generateVapidKeys } from './web-push.js';

describe('push messages', () => {
  it('contain no personal data and carry the deep link', () => {
    const m = pushMessage('OFFER_NEW', 'en', '/');
    expect(m).toEqual({
      title: 'New job nearby',
      body: 'Tap to view it before it expires.',
      url: '/',
      kind: 'OFFER_NEW',
    });
  });

  it('exist in Hindi for every kind', () => {
    for (const kind of [
      'OFFER_NEW',
      'BOOKING_ASSIGNED',
      'MECHANIC_ARRIVED',
      'BOOKING_COMPLETED',
      'MECHANIC_STALE',
    ] as const) {
      expect(pushMessage(kind, 'hi', '/').title).toMatch(/[ऀ-ॿ]/);
    }
  });
});

describe('VAPID keys', () => {
  it('generates a URL-safe P-256 key pair', () => {
    const keys = generateVapidKeys();
    expect(keys.publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/);
    expect(keys.privateKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});
