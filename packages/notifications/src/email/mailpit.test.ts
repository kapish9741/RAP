import { afterEach, describe, expect, it, vi } from 'vitest';

import { createMailpitTransport } from './mailpit.js';
import { EmailDeliveryError } from './transport.js';

const message = { to: { email: 'a@example.com' }, subject: 's', text: 't', html: '<p>t</p>' };
const transport = createMailpitTransport({
  baseUrl: 'http://localhost:8025',
  from: { email: 'no-reply@roadside.local', name: 'Roadside' },
});

afterEach(() => vi.unstubAllGlobals());

describe('mailpit transport', () => {
  it('posts the message to the send API and returns the message id', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ID: 'm1' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(transport.send(message)).resolves.toEqual({ providerMessageId: 'm1' });
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toBe('http://localhost:8025/api/v1/send');
    expect(JSON.parse(init.body as string)).toMatchObject({
      To: [{ Email: 'a@example.com' }],
      Subject: 's',
    });
  });

  it('marks 5xx failures retryable and 4xx failures permanent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })));
    await expect(transport.send(message)).rejects.toMatchObject({ retryable: true });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 400 })));
    const error = await transport.send(message).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EmailDeliveryError);
    expect(error).toMatchObject({ retryable: false });
  });
});
