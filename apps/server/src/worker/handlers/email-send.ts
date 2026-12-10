import type { Job } from 'pg-boss';
import type { Logger } from 'pino';

import { eq, schema, sql, type Database } from '@roadside/database';
import { EmailDeliveryError, renderEmail, type EmailTransport } from '@roadside/notifications';

import type { JobData } from '../../infra/jobs.js';

/** After this many attempts a retryable failure is recorded as FAILED (pg-boss retryLimit is 5). */
const MAX_ATTEMPTS = 6;

/**
 * Sends one email exactly once (architecture §13.2): the delivery log row keyed by `dedupeKey`
 * makes retries skip already-sent messages, and the same key is passed to the provider.
 * Throwing lets pg-boss retry with backoff; permanent failures are logged and not retried.
 */
export function emailSendHandler(ctx: {
  db: { db: Database };
  email: EmailTransport;
  logger: Logger;
}) {
  return async (jobs: Job<JobData<'email.send'>>[]) => {
    for (const job of jobs) {
      const d = job.data;
      const db = ctx.db.db;
      await db
        .insert(schema.notifications)
        .values({
          channel: 'EMAIL',
          template: d.template,
          recipientUserId: d.recipientUserId ?? null,
          toAddress: d.to,
          bookingId: d.bookingId ?? null,
          dedupeKey: d.dedupeKey,
        })
        .onConflictDoNothing();
      const [row] = await db
        .select()
        .from(schema.notifications)
        .where(eq(schema.notifications.dedupeKey, d.dedupeKey));
      if (!row || row.status === 'SENT' || row.status === 'FAILED') continue;

      try {
        const rendered = await renderEmail(
          d.template,
          { name: d.name, url: d.url, ...d.data },
          d.locale,
        );
        const result = await ctx.email.send({
          to: { email: d.to, name: d.name },
          ...rendered,
          idempotencyKey: d.dedupeKey,
        });
        await db
          .update(schema.notifications)
          .set({
            status: 'SENT',
            attempts: sql`${schema.notifications.attempts} + 1`,
            provider: ctx.email.name,
            providerMessageId: result.providerMessageId,
            sentAt: sql`now()`,
            errorCode: null,
          })
          .where(eq(schema.notifications.id, row.id));
        ctx.logger.info(
          { jobId: job.id, template: d.template, provider: ctx.email.name },
          'email sent',
        );
      } catch (error) {
        const retryable = !(error instanceof EmailDeliveryError) || error.retryable;
        const attempts = row.attempts + 1;
        const failed = !retryable || attempts >= MAX_ATTEMPTS;
        await db
          .update(schema.notifications)
          .set({
            attempts,
            errorCode: error instanceof Error ? error.message.slice(0, 200) : 'unknown',
            ...(failed ? { status: 'FAILED' as const } : {}),
          })
          .where(eq(schema.notifications.id, row.id));
        ctx.logger.warn(
          { err: error, template: d.template, attempts, retryable },
          'email send failed',
        );
        if (!failed) throw error;
      }
    }
  };
}
