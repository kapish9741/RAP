import { LifeBuoy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { Button, EmergencyNotice } from '@roadside/ui';

export function HomePage() {
  const { t } = useTranslation('apps');
  return (
    <div className="flex flex-1 flex-col gap-8">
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
