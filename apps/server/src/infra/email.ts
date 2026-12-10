import {
  createMailpitTransport,
  createResendTransport,
  type EmailTransport,
} from '@roadside/notifications';

import type { ServerEnv } from '../env.js';

export function createEmailTransport(env: ServerEnv): EmailTransport {
  switch (env.EMAIL_TRANSPORT) {
    case 'mailpit':
      return createMailpitTransport({
        baseUrl: env.MAILPIT_URL,
        from: { email: env.EMAIL_FROM, name: env.EMAIL_FROM_NAME },
      });
    case 'resend':
      return createResendTransport({
        apiKey: env.RESEND_API_KEY ?? '',
        from: { email: env.EMAIL_FROM, name: env.EMAIL_FROM_NAME },
      });
  }
}
