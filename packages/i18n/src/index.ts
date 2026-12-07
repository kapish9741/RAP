import type { Locale } from '@roadside/contracts';

import enAdmin from './locales/en/admin.json';
import enApps from './locales/en/apps.json';
import enAuth from './locales/en/auth.json';
import enCommon from './locales/en/common.json';
import enCustomer from './locales/en/customer.json';
import enMechanic from './locales/en/mechanic.json';
import hiAdmin from './locales/hi/admin.json';
import hiApps from './locales/hi/apps.json';
import hiAuth from './locales/hi/auth.json';
import hiCommon from './locales/hi/common.json';
import hiCustomer from './locales/hi/customer.json';
import hiMechanic from './locales/hi/mechanic.json';

export const namespaces = ['common', 'auth', 'apps', 'customer', 'mechanic', 'admin'] as const;
export const defaultNamespace = 'common';
export const fallbackLocale: Locale = 'en';

/** i18next resources. English is the source of truth; Hindi must have every key (tested). */
export const resources = {
  en: {
    common: enCommon,
    auth: enAuth,
    apps: enApps,
    customer: enCustomer,
    mechanic: enMechanic,
    admin: enAdmin,
  },
  hi: {
    common: hiCommon,
    auth: hiAuth,
    apps: hiApps,
    customer: hiCustomer,
    mechanic: hiMechanic,
    admin: hiAdmin,
  },
} as const;

/** Display time zone for the pilot; storage is always UTC (architecture §3.1). */
export const DISPLAY_TIME_ZONE = 'Asia/Kolkata';

const intlLocale: Record<Locale, string> = { en: 'en-IN', hi: 'hi-IN' };

/** Formats integer paise as rupees, e.g. 12550 → "₹125.50". */
export function formatInr(paise: number, locale: Locale): string {
  if (!Number.isInteger(paise)) throw new Error('Amounts must be integer paise');
  return new Intl.NumberFormat(intlLocale[locale], {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

export function formatDateTime(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale[locale], {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: DISPLAY_TIME_ZONE,
  }).format(date);
}

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'hi';
}
