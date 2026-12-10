import {
  EmailDeliveryError,
  type EmailAddress,
  type EmailMessage,
  type EmailTransport,
} from './transport.js';

/** Resend over its HTTP API (no SDK needed). The dedupe key doubles as Resend's Idempotency-Key. */
export function createResendTransport(options: {
  apiKey: string;
  from: EmailAddress;
  baseUrl?: string;
}): EmailTransport {
  const from = options.from.name
    ? `${options.from.name} <${options.from.email}>`
    : options.from.email;
  return {
    name: 'resend',
    async send(message: EmailMessage) {
      const response = await fetch(`${options.baseUrl ?? 'https://api.resend.com'}/emails`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          'content-type': 'application/json',
          ...(message.idempotencyKey ? { 'idempotency-key': message.idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from,
          to: [message.to.name ? `${message.to.name} <${message.to.email}>` : message.to.email],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        // 429 and 5xx are worth retrying; 4xx (bad address, unverified domain) are not.
        throw new EmailDeliveryError(
          `Resend responded ${response.status}`,
          response.status === 429 || response.status >= 500,
        );
      }
      const body = (await response.json()) as { id?: string };
      return { providerMessageId: body.id ?? 'unknown' };
    },
  };
}
