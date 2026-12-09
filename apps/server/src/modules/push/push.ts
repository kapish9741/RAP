import type { Logger } from 'pino';

import type { Principal } from '@roadside/auth';
import type { Locale } from '@roadside/contracts';
import { and, eq, isNull, schema, sql, type Database } from '@roadside/database';
import { pushMessage, type PushKind, type PushSender } from '@roadside/notifications';

import { AppError } from '../../errors.js';
import type { JobQueue } from '../../infra/jobs.js';

export type PushTarget = { userId: string } | { guestContactId: string };

/** Per-kind delivery policy (ADR-0008): offers expire fast and are urgent; the rest can wait. */
const policy: Record<PushKind, { ttlSeconds: number; urgency: 'normal' | 'high' }> = {
  OFFER_NEW: { ttlSeconds: 30, urgency: 'high' },
  BOOKING_ASSIGNED: { ttlSeconds: 600, urgency: 'high' },
  MECHANIC_ARRIVED: { ttlSeconds: 600, urgency: 'high' },
  BOOKING_COMPLETED: { ttlSeconds: 3600, urgency: 'normal' },
  MECHANIC_STALE: { ttlSeconds: 600, urgency: 'normal' },
  QUOTE_RECEIVED: { ttlSeconds: 900, urgency: 'high' },
  PAYMENT_RECORDED: { ttlSeconds: 86400, urgency: 'normal' },
};

export async function subscribe(
  db: Database,
  principal: Principal,
  input: {
    endpoint: string;
    p256dh: string;
    auth: string;
    locale: Locale;
    userAgent?: string | undefined;
  },
): Promise<void> {
  const owner =
    principal.kind === 'user'
      ? { userId: principal.userId, guestContactId: null }
      : principal.kind === 'guest'
        ? { userId: null, guestContactId: principal.guestContactId }
        : null;
  if (!owner) throw new AppError('FORBIDDEN', 'Not allowed');
  // An endpoint belongs to one device; re-subscribing moves it to the current owner.
  await db
    .insert(schema.pushSubscriptions)
    .values({
      ...owner,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      locale: input.locale,
      userAgent: input.userAgent ?? null,
    })
    .onConflictDoUpdate({
      target: schema.pushSubscriptions.endpoint,
      set: {
        ...owner,
        p256dh: input.p256dh,
        auth: input.auth,
        locale: input.locale,
        revokedAt: null,
        failureCount: 0,
      },
    });
}

export async function unsubscribe(db: Database, endpoint: string): Promise<void> {
  await db
    .update(schema.pushSubscriptions)
    .set({ revokedAt: sql`now()` })
    .where(eq(schema.pushSubscriptions.endpoint, endpoint));
}

/** Queues a push in the caller's transaction (outbox): it goes out only if the change commits. */
export async function enqueuePush(
  jobs: Pick<JobQueue, 'enqueue'>,
  tx: Database,
  input: { target: PushTarget; kind: PushKind; url: string; topic?: string; dedupeKey: string },
): Promise<void> {
  await jobs.enqueue(
    'push.send',
    { ...input.target, kind: input.kind, url: input.url, topic: input.topic ?? null },
    { tx, singletonKey: input.dedupeKey },
  );
}

/** Worker side: sends to every live subscription of the target; revokes gone ones. */
export async function deliverPush(
  deps: { db: Database; sender: PushSender | null; logger: Logger },
  job: {
    userId?: string | undefined;
    guestContactId?: string | undefined;
    kind: PushKind;
    url: string;
    topic: string | null;
  },
): Promise<void> {
  if (!deps.sender) return; // push not configured: sockets and polling still deliver
  const owner = job.userId
    ? eq(schema.pushSubscriptions.userId, job.userId)
    : eq(schema.pushSubscriptions.guestContactId, job.guestContactId ?? '');
  const subs = await deps.db
    .select()
    .from(schema.pushSubscriptions)
    .where(and(owner, isNull(schema.pushSubscriptions.revokedAt)));
  const { ttlSeconds, urgency } = policy[job.kind];
  for (const sub of subs) {
    try {
      const result = await deps.sender.send(sub, pushMessage(job.kind, sub.locale, job.url), {
        ttlSeconds,
        urgency,
        topic: job.topic ?? undefined,
      });
      await deps.db
        .update(schema.pushSubscriptions)
        .set(
          result.status === 'gone'
            ? { revokedAt: sql`now()` }
            : { lastSuccessAt: sql`now()`, failureCount: 0 },
        )
        .where(eq(schema.pushSubscriptions.id, sub.id));
    } catch (err) {
      deps.logger.warn({ err, kind: job.kind }, 'push delivery failed');
      await deps.db
        .update(schema.pushSubscriptions)
        .set({ failureCount: sql`${schema.pushSubscriptions.failureCount} + 1` })
        .where(eq(schema.pushSubscriptions.id, sub.id));
    }
  }
}
