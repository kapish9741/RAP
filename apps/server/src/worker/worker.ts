import type { AppContext } from '../context.js';
import { dispatchDeps } from '../modules/dispatch/deps.js';
import { runDispatchRound } from '../modules/dispatch/round.js';
import { deleteOldLocations, sweepStalePresence } from '../modules/presence/presence.js';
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

  await boss.work('presence.sweep', { pollingIntervalSeconds: 10 }, async () => {
    const closed = await sweepStalePresence({
      db: ctx.db.db,
      redis: ctx.redis,
      logger: ctx.logger,
    });
    if (closed > 0) ctx.logger.info({ closed }, 'closed stale presence sessions');
  });
  await boss.work('maintenance.daily', { pollingIntervalSeconds: 30 }, async () => {
    const deleted = await deleteOldLocations(ctx.db.db, ctx.env.LOCATION_RETENTION_DAYS);
    ctx.logger.info(
      { deleted, retentionDays: ctx.env.LOCATION_RETENTION_DAYS },
      'location retention applied',
    );
  });

  await boss.schedule('presence.sweep', '*/2 * * * *', {});
  await boss.schedule('maintenance.daily', '0 3 * * *', {}, { tz: 'Asia/Kolkata' });
  ctx.logger.info('worker started');
}
