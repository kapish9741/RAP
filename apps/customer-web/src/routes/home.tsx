import { LifeBuoy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { Button, EmergencyNotice } from '@roadside/ui';

import { loadTracked } from '../lib/session.js';

export function HomePage() {
  const { t } = useTranslation(['apps', 'customer']);
  const tracked = loadTracked();
  return (
    <div className="flex flex-1 flex-col gap-8">
      {tracked?.requestId ? (
        <Button asChild variant="outline" size="lg">
          <Link to={`/request/${tracked.requestId}`}>{t('customer:request.track.resume')}</Link>
        </Button>
      ) : null}
      <section className="flex flex-1 flex-col justify-center gap-6 py-8">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            {t('customer.home.title')}
          </h1>
          <p className="text-muted-foreground">{t('customer.home.subtitle')}</p>
        </div>
        <Button asChild size="xl" className="w-full sm:w-auto">
          <Link to="/help">
            <LifeBuoy className="size-6" />
            {t('customer.home.cta')}
          </Link>
        </Button>
      </section>
      <EmergencyNotice />
    </div>
  );
}
