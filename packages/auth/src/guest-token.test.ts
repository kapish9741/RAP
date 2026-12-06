import { describe, expect, it } from 'vitest';

import { generateGuestToken, hashGuestToken, isWellFormedGuestToken } from './guest-token.js';

describe('guest tokens', () => {
  it('are prefixed, URL-safe and carry 256 bits', () => {
    const { token } = generateGuestToken();
    expect(token).toMatch(/^gt_[A-Za-z0-9_-]{43}$/);
    expect(isWellFormedGuestToken(token)).toBe(true);
  });

  it('are unique per call', () => {
    const tokens = new Set(Array.from({ length: 1000 }, () => generateGuestToken().token));
    expect(tokens.size).toBe(1000);
  });

  it('store only a 64-char hex hash that matches re-hashing the token', () => {
    const { token, tokenHash } = generateGuestToken();
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashGuestToken(token)).toBe(tokenHash);
    expect(tokenHash).not.toContain(token.slice(3));
  });

  it('rejects malformed input before touching the database', () => {
    expect(isWellFormedGuestToken('')).toBe(false);
    expect(isWellFormedGuestToken('gt_short')).toBe(false);
    expect(isWellFormedGuestToken(`xx_${'a'.repeat(43)}`)).toBe(false);
  });
});
