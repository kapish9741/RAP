import { describe, expect, it } from 'vitest';

import { errorCodes } from './codes.js';
import { apiErrorSchema, errorStatus } from './errors.js';

describe('error contract', () => {
  it('maps every code to an HTTP error status', () => {
    for (const code of errorCodes) {
      expect(errorStatus[code]).toBeGreaterThanOrEqual(400);
    }
  });

  it('rejects unknown codes so clients can rely on the closed set', () => {
    const parsed = apiErrorSchema.safeParse({
      error: { code: 'SOMETHING_NEW', message: 'x', requestId: 'r1' },
    });
    expect(parsed.success).toBe(false);
  });
});
