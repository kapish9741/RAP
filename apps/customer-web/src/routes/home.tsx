import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { Button, EmergencyNotice } from '@roadside/ui';

import { loadTracked } from '../lib/session.js';

/** Decorative stand-in for the map: a few streets and a pulsing pin. */
function HeroMap() {
  return (
    <div
      aria-hidden
      className="relative h-56 overflow-hidden rounded-3xl bg-surface sm:h-64 dark:bg-surface"
    >
      <div className="absolute inset-y-0 left-[48%] w-3 bg-background/90" />
      <div className="absolute inset-x-0 top-[30%] h-2.5 -rotate-3 bg-background/90" />
      <div className="absolute inset-x-0 top-[72%] h-2.5 rotate-2 bg-background/90" />
      <div className="absolute inset-y-0 left-[18%] w-2 rotate-3 bg-background/80" />
      <div className="absolute inset-x-0 top-[50%] h-4 -rotate-6 bg-[#ffe1b0] dark:bg-[#3a3122]" />
      <div className="absolute top-[8%] right-[8%] h-20 w-28 rounded-xl bg-[#dcebdd] dark:bg-[#17201c]" />
      <div className="absolute top-1/2 left-1/2 -translate-1/2">
        <span className="marker-pulse block size-6 rounded-full border-4 border-background bg-primary shadow-lg" />
      </div>
    </div>
  );
}

export function HomePage() {
  const { t } = useTranslation(['apps', 'customer']);
  const tracked = loadTracked();
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4">
      {tracked?.requestId ? (
        <Button asChild variant="outline" size="lg" className="animate-rise">
          <Link to={`/request/${tracked.requestId}`}>{t('customer:request.track.resume')}</Link>
        </Button>
      ) : null}
      <HeroMap />
      <section className="animate-sheet -mt-10 flex flex-col gap-5 rounded-3xl border bg-card p-6 shadow-[0_-10px_40px_-20px_rgb(27_27_31/0.25)]">
        <div className="animate-rise grid gap-2 [animation-delay:120ms]">
          <h1 className="text-3xl leading-tight font-extrabold tracking-tight sm:text-4xl">
            {t('customer.home.title')}
          </h1>
          <p className="text-muted-foreground">{t('customer.home.subtitle')}</p>
        </div>
        <Button
          asChild
          size="xl"
          className="animate-rise w-full justify-between [animation-delay:220ms]"
        >
          <Link to="/help">
            {t('customer.home.cta')}
            <ArrowRight className="size-6" />
          </Link>
        </Button>
      </section>
      <EmergencyNotice />
    </div>
  );
}
