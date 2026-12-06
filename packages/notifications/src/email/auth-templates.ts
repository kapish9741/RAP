import type { Locale } from '@roadside/contracts';

// Plain transactional templates for Phase 1. Phase 9 replaces them with React Email.

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

interface LinkEmailInput {
  name: string;
  url: string;
  locale: Locale;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

interface Copy {
  subject: string;
  greeting: (name: string) => string;
  body: string;
  action: string;
  footer: string;
}

function render(copy: Copy, input: LinkEmailInput): RenderedEmail {
  const text = [copy.greeting(input.name), '', copy.body, input.url, '', copy.footer].join('\n');
  const html = `<!doctype html>
<html lang="${input.locale}">
  <body style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#111;line-height:1.5;max-width:520px;margin:0 auto;padding:24px">
    <p>${escapeHtml(copy.greeting(input.name))}</p>
    <p>${escapeHtml(copy.body)}</p>
    <p><a href="${escapeHtml(input.url)}" style="display:inline-block;background:#111;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${escapeHtml(copy.action)}</a></p>
    <p style="color:#666;font-size:13px">${escapeHtml(copy.footer)}</p>
  </body>
</html>`;
  return { subject: copy.subject, text, html };
}

const verificationCopy: Record<Locale, Copy> = {
  en: {
    subject: 'Verify your email for Roadside',
    greeting: (name) => `Hi ${name},`,
    body: 'Confirm your email address by opening this link. It expires in 24 hours.',
    action: 'Verify email',
    footer: "If you didn't sign up for Roadside, you can ignore this email.",
  },
  hi: {
    subject: 'Roadside के लिए अपना ईमेल सत्यापित करें',
    greeting: (name) => `नमस्ते ${name},`,
    body: 'अपना ईमेल पता पक्का करने के लिए यह लिंक खोलें। यह लिंक 24 घंटे में समाप्त हो जाएगा।',
    action: 'ईमेल सत्यापित करें',
    footer: 'अगर आपने Roadside पर साइन अप नहीं किया है, तो इस ईमेल को अनदेखा करें।',
  },
};

const resetCopy: Record<Locale, Copy> = {
  en: {
    subject: 'Reset your Roadside password',
    greeting: (name) => `Hi ${name},`,
    body: 'Open this link to choose a new password. It expires in 1 hour.',
    action: 'Choose a new password',
    footer: "If you didn't ask for this, ignore this email. Your password stays the same.",
  },
  hi: {
    subject: 'अपना Roadside पासवर्ड रीसेट करें',
    greeting: (name) => `नमस्ते ${name},`,
    body: 'नया पासवर्ड चुनने के लिए यह लिंक खोलें। यह लिंक 1 घंटे में समाप्त हो जाएगा।',
    action: 'नया पासवर्ड चुनें',
    footer: 'अगर आपने यह अनुरोध नहीं किया है, तो इस ईमेल को अनदेखा करें। आपका पासवर्ड नहीं बदलेगा।',
  },
};

export function renderVerificationEmail(input: LinkEmailInput): RenderedEmail {
  return render(verificationCopy[input.locale], input);
}

export function renderPasswordResetEmail(input: LinkEmailInput): RenderedEmail {
  return render(resetCopy[input.locale], input);
}
