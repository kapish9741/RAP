import { describe, expect, it } from 'vitest';

import { renderEmail, type EmailTemplate } from './messages.js';

const all: EmailTemplate[] = [
  'auth.verify-email',
  'auth.reset-password',
  'booking.assigned',
  'booking.quote',
  'booking.receipt',
  'booking.cancelled',
];
const url = 'http://localhost:5173/request/abc?x=1&y=2';

describe('email templates', () => {
  it('render every template in English and Hindi with the link in HTML and text', async () => {
    for (const template of all) {
      for (const locale of ['en', 'hi'] as const) {
        const email = await renderEmail(
          template,
          { name: 'Asha', url, amount: '₹470', mechanicName: 'Raju' },
          locale,
        );
        expect(email.subject.length, `${template}/${locale}`).toBeGreaterThan(5);
        expect(email.html).toContain('http://localhost:5173/request/abc?x=1&amp;y=2');
        expect(email.text).toContain(url);
        expect(email.html).toContain(`lang="${locale}"`);
        expect(email.text).toContain('112');
      }
    }
  });

  it('escapes user-controlled names', async () => {
    const email = await renderEmail('auth.verify-email', { name: '<script>x</script>', url }, 'en');
    expect(email.html).not.toContain('<script>x');
  });

  it('includes receipt lines', async () => {
    const email = await renderEmail(
      'booking.receipt',
      {
        name: 'Asha',
        url,
        amount: '₹620',
        lines: [
          ['Service charge', '₹150'],
          ['Total', '₹620'],
        ],
      },
      'hi',
    );
    expect(email.subject).toBe('रसीद: ₹620 का भुगतान');
    expect(email.text).toContain('Service charge');
  });
});
