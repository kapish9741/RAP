import { PgBoss, fromDrizzle, type Queue } from 'pg-boss';
import type { Logger } from 'pino';
import { z } from 'zod';

import { localeSchema } from '@roadside/contracts';
import { sql, type Database } from '@roadside/database';

// Every queue, its payload schema and its retry policy in one place. Payloads are validated
// on enqueue so a bad job never reaches the database.
export const jobDefinitions = {
  'email.send': {
    schema: z.object({
      template: z.enum([
        'auth.verify-email',
        'auth.reset-password',
        'booking.assigned',
        'booking.quote',
        'booking.receipt',
        'booking.cancelled',
      ]),
      to: z.email(),
      name: z.string(),
      url: z.url(),
      locale: localeSchema,
      /** Unique per logical email: the delivery log and the provider both use it to drop duplicates. */
      dedupeKey: z.string().min(8).max(200),
      recipientUserId: z.uuid().nullish(),
      bookingId: z.uuid().nullish(),
      data: z
        .object({
          mechanicName: z.string().optional(),
          amount: z.string().optional(),
          lines: z.array(z.tuple([z.string(), z.string()])).optional(),
          reason: z.string().optional(),
          service: z.string().optional(),
        })
        .default({}),
    }),
    queue: {
      retryLimit: 5,
      retryDelay: 30,
      retryBackoff: true,
      expireInSeconds: 60,
      retentionSeconds: 60 * 60 * 24 * 7,
      deleteAfterSeconds: 60 * 60 * 24 * 7,
    },
  },
  'dispatch.round': {
    schema: z.object({
      requestId: z.uuid(),
      attempt: z.number().int().min(1),
      afterRound: z.number().int().min(0),
    }),
    // A round is cheap to repeat (it re-checks state under a row lock), so retry quickly.
    queue: {
      retryLimit: 3,
      retryDelay: 2,
      expireInSeconds: 30,
      retentionSeconds: 86400,
      deleteAfterSeconds: 86400 * 3,
    },
  },
  'push.send': {
    schema: z.object({
      userId: z.uuid().optional(),
      guestContactId: z.uuid().optional(),
      kind: z.enum([
        'OFFER_NEW',
        'BOOKING_ASSIGNED',
        'MECHANIC_ARRIVED',
        'BOOKING_COMPLETED',
        'MECHANIC_STALE',
        'QUOTE_RECEIVED',
        'PAYMENT_RECORDED',
      ]),
      url: z.string().startsWith('/'),
      topic: z.string().max(32).nullable(),
    }),
    // Offers are worthless after 30 s, so failed pushes retry only briefly.
    queue: {
      retryLimit: 2,
      retryDelay: 5,
      expireInSeconds: 30,
      retentionSeconds: 86400,
      deleteAfterSeconds: 86400 * 2,
    },
  },
  'booking.watchdog': {
    schema: z.object({ bookingId: z.uuid() }),
    queue: {
      retryLimit: 1,
      retryDelay: 10,
      expireInSeconds: 30,
      retentionSeconds: 86400,
      deleteAfterSeconds: 86400 * 2,
    },
  },
  'quote.expire': {
    schema: z.object({ quoteId: z.uuid() }),
    queue: {
      retryLimit: 3,
      retryDelay: 10,
      expireInSeconds: 30,
      retentionSeconds: 86400,
      deleteAfterSeconds: 86400 * 2,
    },
  },
  'payment.autoconfirm': {
    schema: z.object({ paymentId: z.uuid() }),
    queue: {
      retryLimit: 3,
      retryDelay: 60,
      expireInSeconds: 60,
      retentionSeconds: 86400 * 7,
      deleteAfterSeconds: 86400 * 7,
    },
  },
  'presence.sweep': {
    schema: z.object({}),
    queue: { retryLimit: 0, expireInSeconds: 60, retentionSeconds: 3600, deleteAfterSeconds: 3600 },
  },
  'maintenance.daily': {
    schema: z.object({}),
    queue: {
      retryLimit: 3,
      retryDelay: 300,
      expireInSeconds: 600,
      retentionSeconds: 86400 * 7,
      deleteAfterSeconds: 86400 * 7,
    },
  },
} satisfies Record<string, { schema: z.ZodType; queue: Omit<Queue, 'name'> }>;

export type JobName = keyof typeof jobDefinitions;
export type JobData<N extends JobName> = z.infer<(typeof jobDefinitions)[N]['schema']>;

export interface EnqueueOptions {
  /** Enqueue inside this transaction (transactional outbox, ADR-0002). */
  tx?: Database;
  singletonKey?: string;
  startAfterSeconds?: number;
}

export interface JobQueue {
  readonly boss: PgBoss;
  enqueue<N extends JobName>(
    name: N,
    data: JobData<N>,
    options?: EnqueueOptions,
  ): Promise<string | null>;
  isStarted(): boolean;
  stop(timeoutMs: number): Promise<void>;
}

/**
 * Starts pg-boss (creating or migrating its `pgboss` schema) and makes sure every queue exists.
 * Every entry point starts it; only the worker entry registers handlers.
 */
export async function startJobQueue(options: {
  connectionString: string;
  logger: Logger;
  /** Run maintenance (expiry, retention, schedules). Only the worker should. */
  supervise: boolean;
}): Promise<JobQueue> {
  const boss = new PgBoss({
    connectionString: options.connectionString,
    schema: 'pgboss',
    application_name: 'roadside-jobs',
    max: 4,
    supervise: options.supervise,
    schedule: options.supervise,
  });
  boss.on('error', (error) => options.logger.error({ err: error }, 'job queue error'));

  let started = false;
  await boss.start();
  for (const [name, definition] of Object.entries(jobDefinitions)) {
    await boss.createQueue(name, definition.queue);
  }
  started = true;

  return {
    boss,
    isStarted: () => started,
    async enqueue(name, data, enqueueOptions = {}) {
      const payload = jobDefinitions[name].schema.parse(data);
      return boss.send(name, payload, {
        ...(enqueueOptions.tx ? { db: fromDrizzle(enqueueOptions.tx, sql) } : {}),
        ...(enqueueOptions.singletonKey ? { singletonKey: enqueueOptions.singletonKey } : {}),
        ...(enqueueOptions.startAfterSeconds
          ? { startAfter: enqueueOptions.startAfterSeconds }
          : {}),
      });
    },
    async stop(timeoutMs) {
      started = false;
      await boss.stop({ graceful: true, timeout: timeoutMs, close: true });
    },
  };
}
