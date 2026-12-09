import type { Locale } from '@roadside/contracts';

/** What a push says. Never includes names, phone numbers or addresses (no PII on lock screens). */
export type PushKind =
  | 'OFFER_NEW'
  | 'BOOKING_ASSIGNED'
  | 'MECHANIC_ARRIVED'
  | 'BOOKING_COMPLETED'
  | 'MECHANIC_STALE'
  | 'QUOTE_RECEIVED'
  | 'PAYMENT_RECORDED';

const copy: Record<PushKind, Record<Locale, { title: string; body: string }>> = {
  OFFER_NEW: {
    en: { title: 'New job nearby', body: 'Tap to view it before it expires.' },
    hi: { title: 'पास में नया काम', body: 'समय खत्म होने से पहले देखने के लिए टैप करें।' },
  },
  BOOKING_ASSIGNED: {
    en: { title: 'Mechanic assigned', body: 'Your mechanic is on the way. Tap to track.' },
    hi: { title: 'मैकेनिक तय हुआ', body: 'आपका मैकेनिक आ रहा है। देखने के लिए टैप करें।' },
  },
  MECHANIC_ARRIVED: {
    en: { title: 'Your mechanic has arrived', body: 'Read them your start PIN.' },
    hi: { title: 'आपका मैकेनिक पहुँच गया', body: 'उन्हें अपना स्टार्ट पिन बताएं।' },
  },
  BOOKING_COMPLETED: {
    en: { title: 'Job complete', body: 'Pay the mechanic and rate the service.' },
    hi: { title: 'काम पूरा हुआ', body: 'मैकेनिक को भुगतान करें और सेवा को रेट करें।' },
  },
  QUOTE_RECEIVED: {
    en: { title: 'Quote for extra work', body: 'Review the price and approve or decline.' },
    hi: { title: 'अतिरिक्त काम का कोटेशन', body: 'कीमत देखें और स्वीकार या मना करें।' },
  },
  PAYMENT_RECORDED: {
    en: {
      title: 'Confirm your payment',
      body: 'Your mechanic recorded the payment. Please confirm it.',
    },
    hi: { title: 'अपना भुगतान पक्का करें', body: 'मैकेनिक ने भुगतान दर्ज किया है। कृपया पुष्टि करें।' },
  },
  MECHANIC_STALE: {
    en: { title: 'Mechanic connection lost', body: 'You can call your mechanic from the app.' },
    hi: { title: 'मैकेनिक से कनेक्शन टूटा', body: 'आप ऐप से अपने मैकेनिक को कॉल कर सकते हैं।' },
  },
};

export function pushMessage(kind: PushKind, locale: Locale, url: string) {
  return { ...copy[kind][locale], url, kind };
}
