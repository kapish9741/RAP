import { createHash } from 'node:crypto';

import type { AuthEmailSender } from '@roadside/auth';

import type { JobQueue } from '../../infra/jobs.js';

/** One email per link: the link carries a fresh token, so its hash makes a natural dedupe key. */
const keyFor = (kind: string, url: string) =>
  `${kind}:${createHash('sha256').update(url).digest('hex').slice(0, 32)}`;

/** Auth emails go out through the job queue, so a slow or failing provider never blocks sign-up. */
export function createAuthEmailSender(jobs: Pick<JobQueue, 'enqueue'>): AuthEmailSender {
  return {
    async sendVerificationEmail(input) {
      await jobs.enqueue('email.send', {
        template: 'auth.verify-email',
        ...input,
        dedupeKey: keyFor('verify', input.url),
        data: {},
      });
    },
    async sendPasswordResetEmail(input) {
      await jobs.enqueue('email.send', {
        template: 'auth.reset-password',
        ...input,
        dedupeKey: keyFor('reset', input.url),
        data: {},
      });
    },
  };
}
