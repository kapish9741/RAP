import type { AppContext } from '../context.js';
import { emailSendHandler } from './handlers/email-send.js';

/** Registers every queue handler. Handlers must be idempotent: pg-boss retries on failure. */
export async function startWorker(ctx: AppContext): Promise<void> {
  await ctx.jobs.boss.work('email.send', { pollingIntervalSeconds: 2 }, emailSendHandler(ctx));
  ctx.logger.info('worker started');
}
