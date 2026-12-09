/**
 * Seam for a future online payment provider (e.g. Razorpay), ADR-0012. Online payments would go
 * PENDING → PROCESSING → SUCCEEDED | FAILED | REFUNDED, driven only by verified webhooks and
 * processed idempotently (unique provider_payment_id). Fund-splitting and payouts need provider
 * KYC and marketplace approval and are intentionally not built.
 */
export interface PaymentIntent {
  providerPaymentId: string;
  clientSecret: string;
}

export interface ProviderEvent {
  providerPaymentId: string;
  type: 'SUCCEEDED' | 'FAILED' | 'REFUNDED';
  amountPaise: number;
}

export interface PaymentProvider {
  readonly name: string;
  createIntent(input: { paymentId: string; amountPaise: number }): Promise<PaymentIntent>;
  /** Must check the signature over the raw body before trusting anything in it. */
  verifyWebhook(rawBody: Buffer, signatureHeader: string): ProviderEvent;
}

/** The pilot's provider: cash/UPI only, so online payment is refused outright. */
export const noOnlinePayments: PaymentProvider = {
  name: 'none',
  createIntent: () => Promise.reject(new Error('Online payments are not enabled in the pilot')),
  verifyWebhook: () => {
    throw new Error('Online payments are not enabled in the pilot');
  },
};
