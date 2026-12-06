import type { AuthEmailSender } from '@roadside/auth';

import type { JobQueue } from '../../infra/jobs.js';

/** Auth emails go out through the job queue, so a slow or failing provider never blocks sign-up. */
export function createAuthEmailSender(jobs: Pick<JobQueue, 'enqueue'>): AuthEmailSender {
  return {
    async sendVerificationEmail(input) {
      await jobs.enqueue('email.send', { template: 'auth.verify-email', ...input });
    },
    async sendPasswordResetEmail(input) {
      await jobs.enqueue('email.send', { template: 'auth.reset-password', ...input });
    },
  };
}
