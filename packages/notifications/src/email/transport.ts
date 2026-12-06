export interface EmailAddress {
  email: string;
  name?: string | undefined;
}

export interface EmailMessage {
  to: EmailAddress;
  subject: string;
  text: string;
  html: string;
}

/** A provider that can deliver an email. Mailpit locally; Resend in staging and production (Phase 9). */
export interface EmailTransport {
  readonly name: string;
  send(message: EmailMessage): Promise<{ providerMessageId: string }>;
}

export class EmailDeliveryError extends Error {
  constructor(
    message: string,
    /** False when retrying cannot help (e.g. the provider rejected the address). */
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'EmailDeliveryError';
  }
}
