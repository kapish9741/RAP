import { eq, schema, type Database } from '@roadside/database';

import type { JobData, JobQueue } from '../../infra/jobs.js';

/**
 * Receipt-style emails go to registered customers only; guests have no email address and rely on
 * push and the in-app tracker. Email is never the path for anything time-critical (§4 notifications).
 */
export async function emailCustomer(
  deps: { jobs: Pick<JobQueue, 'enqueue'>; customerAppUrl: string },
  tx: Database,
  input: {
    customerUserId: string | null;
    requestId: string;
    bookingId: string;
    template: JobData<'email.send'>['template'];
    dedupeKey: string;
    data?: JobData<'email.send'>['data'];
  },
): Promise<void> {
  if (!input.customerUserId) return;
  const [user] = await tx
    .select()
    .from(schema.users)
    .where(eq(schema.users.id, input.customerUserId));
  if (!user || user.anonymisedAt) return;
  await deps.jobs.enqueue(
    'email.send',
    {
      template: input.template,
      to: user.email,
      name: user.name,
      url: `${deps.customerAppUrl.replace(/\/$/, '')}/request/${input.requestId}`,
      locale: user.preferredLocale,
      dedupeKey: input.dedupeKey,
      recipientUserId: user.id,
      bookingId: input.bookingId,
      data: input.data ?? {},
    },
    { tx },
  );
}
