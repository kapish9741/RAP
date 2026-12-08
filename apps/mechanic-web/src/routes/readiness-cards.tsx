import { BellRing, Download } from 'lucide-react';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert, Button, Section, json, usePushSubscription } from '@roadside/ui';

import { api } from '../lib/config.js';
import { useInstallPrompt } from '../lib/install-prompt.js';

/** Onboarding nudges that decide whether offers reach a backgrounded phone (ADR-0008). */
export function ReadinessCards() {
  const { t, i18n } = useTranslation();
  const getPublicKey = useCallback(
    async () => (await api<{ publicKey: string | null }>('/v1/push/public-key')).publicKey,
    [],
  );
  const register = useCallback(
    (sub: PushSubscriptionJSON & { locale: 'en' | 'hi' }) =>
      api<void>(
        '/v1/push/subscriptions',
        json('POST', { endpoint: sub.endpoint, keys: sub.keys, locale: sub.locale }),
      ),
    [],
  );
  const push = usePushSubscription({
    getPublicKey,
    register,
    locale: i18n.language === 'hi' ? 'hi' : 'en',
  });
  const installer = useInstallPrompt();

  if (push.support === 'granted' && !installer.canInstall) return null;
  return (
    <div className="grid gap-3">
      {push.support === 'needs-install' ? <Alert>{t('notifications.iosInstall')}</Alert> : null}
      {push.support === 'denied' ? (
        <Alert variant="destructive">{t('notifications.denied')}</Alert>
      ) : null}
      {push.support === 'default' ? (
        <Section title={t('notifications.enable')} description={t('notifications.why')}>
          <Button
            className="justify-self-start"
            onClick={() => void push.enable()}
            disabled={push.busy}
          >
            <BellRing />
            {t('notifications.enable')}
          </Button>
        </Section>
      ) : null}
      {installer.canInstall ? (
        <Section title={t('install.title')} description={t('install.body')}>
          <Button
            variant="outline"
            className="justify-self-start"
            onClick={() => void installer.install()}
          >
            <Download />
            {t('install.action')}
          </Button>
        </Section>
      ) : null}
    </div>
  );
}
