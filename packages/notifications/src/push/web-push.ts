import webpush from 'web-push';

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushOptions {
  /** Seconds the push service keeps trying; offers are useless after 30 s (ADR-0008). */
  ttlSeconds: number;
  urgency: 'very-low' | 'low' | 'normal' | 'high';
  /** Collapses duplicates on the device, e.g. one notification per request. */
  topic?: string | undefined;
}

export type PushResult = { status: 'sent' } | { status: 'gone' };

export class PushDeliveryError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'PushDeliveryError';
  }
}

export interface PushSender {
  readonly publicKey: string;
  send(
    subscription: PushSubscriptionKeys,
    payload: object,
    options: PushOptions,
  ): Promise<PushResult>;
}

/** Standard Web Push with VAPID signing; no Firebase SDK (ADR-0008). */
export function createPushSender(config: {
  publicKey: string;
  privateKey: string;
  subject: string;
}): PushSender {
  const vapid = {
    subject: config.subject,
    publicKey: config.publicKey,
    privateKey: config.privateKey,
  };
  return {
    publicKey: config.publicKey,
    async send(subscription, payload, options) {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          JSON.stringify(payload),
          {
            vapidDetails: vapid,
            TTL: options.ttlSeconds,
            urgency: options.urgency,
            ...(options.topic ? { topic: options.topic } : {}),
            timeout: 5_000,
          },
        );
        return { status: 'sent' };
      } catch (error) {
        const statusCode = (error as { statusCode?: number }).statusCode;
        // 404/410: the browser unsubscribed or the subscription expired. Stop using it.
        if (statusCode === 404 || statusCode === 410) return { status: 'gone' };
        throw new PushDeliveryError(
          `push failed (${statusCode ?? 'network'})`,
          statusCode === undefined || statusCode >= 500 || statusCode === 429,
        );
      }
    },
  };
}

export function generateVapidKeys(): { publicKey: string; privateKey: string } {
  return webpush.generateVAPIDKeys();
}
