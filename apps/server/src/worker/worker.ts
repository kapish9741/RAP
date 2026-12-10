import type { AppContext } from '../context.js';
import { dispatchDeps } from '../modules/dispatch/deps.js';
import { runBookingWatchdog } from '../modules/bookings/watchdog.js';
import { runDispatchRound } from '../modules/dispatch/round.js';
import { deliverPush } from '../modules/push/push.js';
import { autoConfirmPayment } from '../modules/money/payments.js';
import { expireQuote } from '../modules/money/quotes.js';
import { runDailyMaintenance } from '../modules/maintenance/maintenance.js';
import { sweepStalePresence } from '../modules/presence/presence.js';
import type { JobData } from '../infra/jobs.js';
import { emailSendHandler } from './handlers/email-send.js';

/**
 * Registers every queue handler and the recurring schedules. Handlers must be idempotent:
 * pg-boss retries on failure. Schedules only fire while an instance is running; Cloud Scheduler
 * calls /internal/cron/daily so daily maintenance happens even when we scale to zero (ADR-0016).
 */
export async function startWorker(ctx: AppContext): Promise<void> {
  const { boss } = ctx.jobs;
  await boss.work('email.send', { pollingIntervalSeconds: 2 }, emailSendHandler(ctx));

  // Dispatch is latency-sensitive: poll every second (architecture §7.5).
  const deps = dispatchDeps(ctx);
  await boss.work<JobData<'dispatch.round'>>(
    'dispatch.round',
    { pollingIntervalSeconds: 1, batchSize: 5 },
    async (jobs) => {
      for (const job of jobs) await runDispatchRound(deps, job.data);
    },
  );

  await boss.work<JobData<'push.send'>>(
    'push.send',
    { pollingIntervalSeconds: 1, batchSize: 10 },
    async (jobs) => {
      for (const job of jobs)
        await deliverPush({ db: ctx.db.db, sender: ctx.push, logger: ctx.logger }, job.data);
    },
  );
  await boss.work<JobData<'booking.watchdog'>>(
    'booking.watchdog',
    { pollingIntervalSeconds: 5 },
    async (jobs) => {
      for (const job of jobs) await runBookingWatchdog(deps, job.data.bookingId);
    },
  );

  await boss.work<JobData<'quote.expire'>>(
    'quote.expire',
    { pollingIntervalSeconds: 5 },
    async (jobs) => {
      for (const job of jobs) await expireQuote(ctx.db.db, job.data.quoteId);
    },
  );
  await boss.work<JobData<'payment.autoconfirm'>>(
    'payment.autoconfirm',
    { pollingIntervalSeconds: 30 },
    async (jobs) => {
      for (const job of jobs) await autoConfirmPayment(deps, job.data.paymentId);
    },
  );

  await boss.work('presence.sweep', { pollingIntervalSeconds: 10 }, async () => {
    const closed = await sweepStalePresence({
      db: ctx.db.db,
      redis: ctx.redis,
      logger: ctx.logger,
    });
    if (closed > 0) ctx.logger.info({ closed }, 'closed stale presence sessions');
  });
  await boss.work('maintenance.daily', { pollingIntervalSeconds: 30 }, async () => {
    const result = await runDailyMaintenance(ctx.db.db, ctx.env.LOCATION_RETENTION_DAYS);
    ctx.logger.info(
      { ...result, retentionDays: ctx.env.LOCATION_RETENTION_DAYS },
      'daily maintenance done',
    );
  });

  await boss.schedule('presence.sweep', '*/2 * * * *', {});
  await boss.schedule('maintenance.daily', '0 3 * * *', {}, { tz: 'Asia/Kolkata' });
  ctx.logger.info('worker started');
}
