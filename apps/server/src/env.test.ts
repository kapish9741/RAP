import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { EnvValidationError, envKeys } from '@roadside/config/env';

import { allowedOrigins, loadEnv, serverEnvSchema } from './env.js';

const local = {
  APP_ENV: 'local',
  DATABASE_URL: 'postgres://roadside:roadside@localhost:54320/roadside',
  REDIS_URL: 'redis://localhost:63790/0',
  API_PUBLIC_URL: 'http://localhost:4000',
  CUSTOMER_APP_URL: 'http://localhost:5173',
  MECHANIC_APP_URL: 'http://localhost:5174',
  ADMIN_APP_URL: 'http://localhost:5175',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  EMAIL_FROM: 'no-reply@roadside.local',
  STORAGE_ENDPOINT: 'http://localhost:8333',
  STORAGE_ACCESS_KEY_ID: 'k',
  STORAGE_SECRET_ACCESS_KEY: 's',
  STORAGE_PRIVATE_BUCKET: 'roadside-private',
  STORAGE_PUBLIC_BUCKET: 'roadside-public',
  STORAGE_PUBLIC_BASE_URL: 'http://localhost:8333/roadside-public',
};

describe('.env.example', () => {
  it('documents every variable the server reads', () => {
    const example = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
    const documented = new Set(
      example
        .split('\n')
        .map((line) => /^([A-Z0-9_]+)=/.exec(line)?.[1])
        .filter(Boolean),
    );
    const missing = envKeys(serverEnvSchema).filter((key) => !documented.has(key));
    expect(missing).toEqual([]);
  });
});

describe('loadEnv', () => {
  it('accepts a minimal local configuration', () => {
    const env = loadEnv(local);
    expect(env.PORT).toBe(4000);
    expect(allowedOrigins(env)).toEqual([
      'http://localhost:5173',
      'http://localhost:5174',
      'http://localhost:5175',
    ]);
  });

  it('requires the proxy secret, client IP header, cookie domain and https when deployed', () => {
    let error: unknown;
    try {
      loadEnv({ ...local, APP_ENV: 'production' });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(EnvValidationError);
    const issues = (error as EnvValidationError).issues.join('\n');
    for (const key of [
      'ORIGIN_AUTH_SECRET',
      'CLIENT_IP_HEADER',
      'COOKIE_DOMAIN',
      'API_PUBLIC_URL',
    ]) {
      expect(issues).toContain(key);
    }
  });
});

describe('simulator flag', () => {
  it('cannot be enabled in production', () => {
    let error: unknown;
    try {
      loadEnv({ ...local, APP_ENV: 'production', SIMULATOR_ENABLED: 'true' });
    } catch (e) {
      error = e;
    }
    expect((error as EnvValidationError).issues.join('\n')).toContain('SIMULATOR_ENABLED');
  });
});
