import i18next, { type i18n } from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';

import type { Locale } from '@roadside/contracts';
import { defaultNamespace, fallbackLocale, isLocale, namespaces, resources } from '@roadside/i18n';

import { Button } from './components/button.js';
import { safeStorage } from './lib/storage.js';

const STORAGE_KEY = 'roadside.locale';

/** Devanagari glyphs are only downloaded when Hindi is actually used. */
function ensureFontFor(locale: Locale): void {
  if (locale === 'hi') void import('@fontsource-variable/noto-sans-devanagari');
  document.documentElement.lang = locale;
}

function initialLocale(): Locale {
  const stored = safeStorage.get(STORAGE_KEY);
  if (isLocale(stored)) return stored;
  return navigator.language.toLowerCase().startsWith('hi') ? 'hi' : 'en';
}

export function createAppI18n(): i18n {
  const instance = i18next.createInstance();
  const lng = initialLocale();
  void instance.use(initReactI18next).init({
    resources,
    lng,
    fallbackLng: fallbackLocale,
    ns: [...namespaces],
    defaultNS: defaultNamespace,
    interpolation: { escapeValue: false }, // React escapes already.
    returnNull: false,
  });
  ensureFontFor(lng);
  instance.on('languageChanged', (next) => {
    if (isLocale(next)) {
      safeStorage.set(STORAGE_KEY, next);
      ensureFontFor(next);
    }
  });
  return instance;
}

export function LanguageToggle() {
  const { t, i18n } = useTranslation();
  const next: Locale = i18n.language === 'hi' ? 'en' : 'hi';
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => void i18n.changeLanguage(next)}
      aria-label={t('language.label')}
    >
      {t(`language.${next}`)}
    </Button>
  );
}
