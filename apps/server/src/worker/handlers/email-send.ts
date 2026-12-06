import type { Job } from 'pg-boss';

import { renderPasswordResetEmail, renderVerificationEmail } from '@roadside/notifications';

import type { AppContext } from '../../context.js';
import type { JobData } from '../../infra/jobs.js';

const renderers = {
  'auth.verify-email': renderVerificationEmail,
  'auth.reset-password': renderPasswordResetEmail,
} as const;

/**
 * Renders and sends one email. Throwing makes pg-boss retry with backoff. The per-message
 * delivery log (`notifications` table with a dedupe key) arrives in Phase 9.
 */
export function emailSendHandler(ctx: Pick<AppContext, 'email' | 'logger'>) {
  return async (jobs: Job<JobData<'email.send'>>[]) => {
    for (const job of jobs) {
      const { template, to, name, url, locale } = job.data;
      const rendered = renderers[template]({ name, url, locale });
      const result = await ctx.email.send({ to: { email: to, name }, ...rendered });
      ctx.logger.info(
        {
          jobId: job.id,
          template,
          provider: ctx.email.name,
          providerMessageId: result.providerMessageId,
        },
        'email sent',
      );
    }
  };
}
