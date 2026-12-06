import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { EnvValidationError, appEnvSchema, envKeys, parseEnv } from './env.js';

const schema = z.object({
  APP_ENV: appEnvSchema,
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.url(),
  SIMULATOR_ENABLED: z.stringbool().default(false),
});

describe('parseEnv', () => {
  it('parses and coerces valid input, applying defaults', () => {
    const env = parseEnv(schema, {
      APP_ENV: 'local',
      DATABASE_URL: 'postgres://u:p@localhost:54320/roadside',
      SIMULATOR_ENABLED: 'true',
    });
    expect(env).toEqual({
      APP_ENV: 'local',
      PORT: 4000,
      DATABASE_URL: 'postgres://u:p@localhost:54320/roadside',
      SIMULATOR_ENABLED: true,
    });
  });

  it('lists every invalid or missing variable at once', () => {
    let error: unknown;
    try {
      parseEnv(schema, { APP_ENV: 'prod', PORT: '99999' });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(EnvValidationError);
    const issues = (error as EnvValidationError).issues;
    expect(issues).toHaveLength(3);
    expect(issues.some((i) => i.startsWith('APP_ENV:'))).toBe(true);
    expect(issues.some((i) => i.startsWith('PORT:'))).toBe(true);
    expect(issues).toContain('DATABASE_URL: is required');
  });

  it('never includes the received value in the error, since it may be a secret', () => {
    const secret = 'super-secret-password-value';
    const strict = z.object({ API_KEY: z.string().length(8) });
    expect(() => parseEnv(strict, { API_KEY: secret })).toThrow(EnvValidationError);
    try {
      parseEnv(strict, { API_KEY: secret });
    } catch (e) {
      expect((e as Error).message).not.toContain(secret);
    }
  });
});

describe('empty values', () => {
  it('treats KEY= as unset so defaults and optional fields apply', () => {
    const env = parseEnv(schema, {
      APP_ENV: 'local',
      DATABASE_URL: 'postgres://u:p@localhost:54320/roadside',
      PORT: '',
      SIMULATOR_ENABLED: '',
    });
    expect(env.PORT).toBe(4000);
    expect(env.SIMULATOR_ENABLED).toBe(false);
  });
});

describe('envKeys', () => {
  it('returns the declared variable names sorted', () => {
    expect(envKeys(schema)).toEqual(['APP_ENV', 'DATABASE_URL', 'PORT', 'SIMULATOR_ENABLED']);
  });
});
