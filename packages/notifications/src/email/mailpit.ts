import {
  EmailDeliveryError,
  type EmailAddress,
  type EmailMessage,
  type EmailTransport,
} from './transport.js';

/** Local development transport using Mailpit's HTTP send API; open http://localhost:8025 to read mail. */
export function createMailpitTransport(options: {
  baseUrl: string;
  from: EmailAddress;
}): EmailTransport {
  return {
    name: 'mailpit',
    async send(message: EmailMessage) {
      const response = await fetch(new URL('/api/v1/send', options.baseUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          From: { Email: options.from.email, Name: options.from.name ?? '' },
          To: [{ Email: message.to.email, Name: message.to.name ?? '' }],
          Subject: message.subject,
          Text: message.text,
          HTML: message.html,
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) {
        throw new EmailDeliveryError(
          `Mailpit responded ${response.status}`,
          response.status >= 500,
        );
      }
      const body = (await response.json()) as { ID?: string };
      return { providerMessageId: body.ID ?? 'unknown' };
    },
  };
}
