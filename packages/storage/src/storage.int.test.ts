import { describe, expect, it } from 'vitest';

import { createStorage } from './storage.js';

const endpoint = process.env.TEST_S3_ENDPOINT ?? 'http://localhost:8333';
const storage = createStorage({
  endpoint,
  accessKeyId: 'roadside',
  secretAccessKey: 'roadside-local-secret',
  privateBucket: 'roadside-private',
  publicBucket: 'roadside-public',
  publicBaseUrl: `${endpoint}/roadside-public`,
});

describe('storage against the local S3 server', () => {
  it('keeps private objects unreadable without a signed URL', async () => {
    const key = `test/${Date.now()}-private.txt`;
    await storage.put('private', key, new TextEncoder().encode('secret'), 'text/plain');

    const anonymous = await fetch(`${endpoint}/roadside-private/${key}`);
    expect(anonymous.ok).toBe(false);

    const signed = await fetch(await storage.signedReadUrl(key, 60));
    expect(await signed.text()).toBe('secret');
    await storage.delete('private', key);
  });

  it('serves public objects anonymously', async () => {
    const key = `test/${Date.now()}-public.txt`;
    await storage.put('public', key, new TextEncoder().encode('hello'), 'text/plain');
    const response = await fetch(storage.publicUrl(key));
    expect(await response.text()).toBe('hello');
    await storage.delete('public', key);
  });
});
