// tsx in dev only applies the server's tsconfig inside apps/server, so pin the JSX runtime here.
/** @jsxRuntime automatic @jsxImportSource react */
import { render } from '@react-email/render';

import type { Locale } from '@roadside/contracts';

import { Action, EmailLayout, Lines, Paragraph } from './layout.js';

export type EmailTemplate =
  | 'auth.verify-email'
  | 'auth.reset-password'
  | 'booking.assigned'
  | 'booking.quote'
  | 'booking.receipt'
  | 'booking.cancelled';

export interface EmailData {
  name: string;
  url: string;
  /** Pre-formatted (INR, Asia/Kolkata) by the caller so templates stay locale-agnostic. */
  mechanicName?: string | undefined;
  amount?: string | undefined;
  lines?: Array<[string, string]> | undefined;
  reason?: string | undefined;
  service?: string | undefined;
}

type Copy = { subject: (d: EmailData) => string; body: (d: EmailData) => string[]; action: string };

const footer: Record<Locale, string> = {
  en: 'Roadside is not an emergency service. If anyone is hurt or in danger, call 112.',
  hi: 'Roadside आपातकालीन सेवा नहीं है। अगर कोई घायल है या खतरे में है, तो 112 पर कॉल करें।',
};

const copy: Record<EmailTemplate, Record<Locale, Copy>> = {
  'auth.verify-email': {
    en: {
      subject: () => 'Verify your email for Roadside',
      body: (d) => [
        `Hi ${d.name},`,
        'Confirm your email address by opening this link. It expires in 24 hours.',
        "If you didn't sign up for Roadside, you can ignore this email.",
      ],
      action: 'Verify email',
    },
    hi: {
      subject: () => 'Roadside के लिए अपना ईमेल सत्यापित करें',
      body: (d) => [
        `नमस्ते ${d.name},`,
        'अपना ईमेल पता पक्का करने के लिए यह लिंक खोलें। यह लिंक 24 घंटे में समाप्त हो जाएगा।',
        'अगर आपने Roadside पर साइन अप नहीं किया है, तो इस ईमेल को अनदेखा करें।',
      ],
      action: 'ईमेल सत्यापित करें',
    },
  },
  'auth.reset-password': {
    en: {
      subject: () => 'Reset your Roadside password',
      body: (d) => [
        `Hi ${d.name},`,
        'Open this link to choose a new password. It expires in 1 hour.',
        "If you didn't ask for this, ignore this email. Your password stays the same.",
      ],
      action: 'Choose a new password',
    },
    hi: {
      subject: () => 'अपना Roadside पासवर्ड रीसेट करें',
      body: (d) => [
        `नमस्ते ${d.name},`,
        'नया पासवर्ड चुनने के लिए यह लिंक खोलें। यह लिंक 1 घंटे में समाप्त हो जाएगा।',
        'अगर आपने यह अनुरोध नहीं किया है, तो इस ईमेल को अनदेखा करें। आपका पासवर्ड नहीं बदलेगा।',
      ],
      action: 'नया पासवर्ड चुनें',
    },
  },
  'booking.assigned': {
    en: {
      subject: (d) => `${d.mechanicName ?? 'A mechanic'} is on the way`,
      body: (d) => [
        `Hi ${d.name},`,
        `${d.mechanicName ?? 'Your mechanic'} accepted your ${d.service ?? 'request'} and is heading to you. Track them and see your start PIN in the app.`,
      ],
      action: 'Track your mechanic',
    },
    hi: {
      subject: (d) => `${d.mechanicName ?? 'मैकेनिक'} आ रहे हैं`,
      body: (d) => [
        `नमस्ते ${d.name},`,
        `${d.mechanicName ?? 'आपके मैकेनिक'} ने आपका ${d.service ?? 'अनुरोध'} स्वीकार किया है और आपकी ओर आ रहे हैं। ऐप में उन्हें ट्रैक करें और अपना स्टार्ट पिन देखें।`,
      ],
      action: 'मैकेनिक को ट्रैक करें',
    },
  },
  'booking.quote': {
    en: {
      subject: (d) => `Quote for extra work: ${d.amount ?? ''}`,
      body: (d) => [
        `Hi ${d.name},`,
        `Your mechanic has quoted ${d.amount ?? ''} for extra work. Approve or decline it in the app within 15 minutes.`,
      ],
      action: 'Review the quote',
    },
    hi: {
      subject: (d) => `अतिरिक्त काम का कोटेशन: ${d.amount ?? ''}`,
      body: (d) => [
        `नमस्ते ${d.name},`,
        `आपके मैकेनिक ने अतिरिक्त काम के लिए ${d.amount ?? ''} का कोटेशन दिया है। 15 मिनट के अंदर ऐप में स्वीकार या मना करें।`,
      ],
      action: 'कोटेशन देखें',
    },
  },
  'booking.receipt': {
    en: {
      subject: (d) => `Receipt: ${d.amount ?? ''} paid`,
      body: (d) => [
        `Hi ${d.name},`,
        `Thanks for using Roadside. Here is your receipt for ${d.service ?? 'your service'}, paid directly to ${d.mechanicName ?? 'your mechanic'}.`,
      ],
      action: 'Rate your mechanic',
    },
    hi: {
      subject: (d) => `रसीद: ${d.amount ?? ''} का भुगतान`,
      body: (d) => [
        `नमस्ते ${d.name},`,
        `Roadside इस्तेमाल करने के लिए धन्यवाद। ${d.service ?? 'आपकी सेवा'} की रसीद यह है, जिसका भुगतान सीधे ${d.mechanicName ?? 'आपके मैकेनिक'} को हुआ।`,
      ],
      action: 'अपने मैकेनिक को रेट करें',
    },
  },
  'booking.cancelled': {
    en: {
      subject: () => 'Your booking was cancelled',
      body: (d) => [
        `Hi ${d.name},`,
        `Your booking was cancelled${d.reason ? `: ${d.reason}` : '.'} If you still need help, start a new request.`,
      ],
      action: 'Open Roadside',
    },
    hi: {
      subject: () => 'आपकी बुकिंग रद्द हो गई',
      body: (d) => [
        `नमस्ते ${d.name},`,
        `आपकी बुकिंग रद्द हो गई${d.reason ? `: ${d.reason}` : '।'} अगर अभी भी मदद चाहिए, तो नया अनुरोध शुरू करें।`,
      ],
      action: 'Roadside खोलें',
    },
  },
};

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** Renders a template to HTML and a plain-text alternative. Names are escaped by React. */
export async function renderEmail(
  template: EmailTemplate,
  data: EmailData,
  locale: Locale,
): Promise<RenderedEmail> {
  const c = copy[template][locale];
  const paragraphs = c.body(data);
  const element = (
    <EmailLayout lang={locale} preview={paragraphs[1] ?? c.subject(data)} footer={footer[locale]}>
      {paragraphs.map((p, i) => (
        <Paragraph key={i}>{p}</Paragraph>
      ))}
      {data.lines?.length ? <Lines rows={data.lines} /> : null}
      <Action href={data.url}>{c.action}</Action>
    </EmailLayout>
  );
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  return { subject: c.subject(data), html, text };
}
