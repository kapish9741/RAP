import { describe, expect, it } from 'vitest';

import { renderPasswordResetEmail, renderVerificationEmail } from './auth-templates.js';

const url =
  'http://localhost:4000/v1/auth/verify-email?token=abc&callbackURL=http://localhost:5173';

describe('auth email templates', () => {
  it('include the link in both text and HTML', () => {
    const email = renderVerificationEmail({ name: 'Asha', url, locale: 'en' });
    expect(email.text).toContain(url);
    expect(email.html).toContain(url.replaceAll('&', '&amp;'));
  });

  it('escape user-controlled names in HTML', () => {
    const email = renderVerificationEmail({ name: '<script>x</script>', url, locale: 'en' });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
  });

  it('render Hindi copy for Hindi users', () => {
    const email = renderPasswordResetEmail({ name: 'रवि', url, locale: 'hi' });
    expect(email.subject).toBe('अपना Roadside पासवर्ड रीसेट करें');
    expect(email.html).toContain('lang="hi"');
    expect(email.text).toContain('नमस्ते रवि,');
  });
});
