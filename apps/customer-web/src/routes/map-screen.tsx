import { ArrowLeft, Phone } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { LanguageToggle, ThemeToggle, cn } from '@roadside/ui';

import { useMe } from '../lib/me.js';

const pill =
  'flex h-11 items-center rounded-full bg-background shadow-[0_4px_14px_rgb(27_27_31/0.12)]';

/** Floating controls over the map: brand or back on the left, language/theme/account right. */
function TopBar({ onBack }: { onBack?: (() => void) | undefined }) {
  const { t } = useTranslation(['auth', 'customer']);
  const me = useMe();
  return (
    <div className="animate-rise mx-auto flex max-w-xl items-center justify-between gap-2 p-4">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          aria-label={t('customer:request.back')}
          className={cn(pill, 'pressable w-11 justify-center')}
        >
          <ArrowLeft className="size-5" />
        </button>
      ) : (
        <Link to="/" className={cn(pill, 'gap-2 px-4 text-base font-extrabold tracking-tight')}>
          <span aria-hidden className="size-2.5 rounded-full bg-primary" />
          Roadside
        </Link>
      )}
      <div className="flex items-center gap-2">
        <div className={cn(pill, 'px-1')}>
          <LanguageToggle />
          <ThemeToggle />
        </div>
        <Link
          to={me.data ? '/account' : '/sign-in'}
          className={cn(pill, 'pressable px-4 text-sm font-semibold')}
        >
          {me.data ? me.data.name.split(' ')[0] : t('signIn.submit')}
        </Link>
      </div>
    </div>
  );
}

/**
 * The map fills the top of the screen and stays put; the content sheet scrolls up over it.
 * Taps on the visible map above the sheet reach the map.
 */
export function MapScreen({
  map,
  onBack,
  children,
}: {
  map: ReactNode;
  onBack?: (() => void) | undefined;
  children: ReactNode;
}) {
  return (
    <div className="relative min-h-dvh bg-surface">
      <div className="fixed inset-x-0 top-0 h-[48dvh]">{map}</div>
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 [&>*]:pointer-events-auto">
        <TopBar onBack={onBack} />
      </div>
      <div className="pointer-events-none relative z-10 pt-[38dvh]">
        <section className="animate-sheet pointer-events-auto mx-auto flex min-h-[62dvh] max-w-xl flex-col gap-4 rounded-t-[28px] bg-card px-5 pt-2.5 pb-8 shadow-[0_-10px_40px_-12px_rgb(27_27_31/0.18)]">
          <span aria-hidden className="mx-auto h-1.5 w-10 rounded-full bg-border" />
          {children}
        </section>
      </div>
    </div>
  );
}

/** Same footprint as the map, shown while the map bundle loads. */
export function MapPlaceholder() {
  return <div className="size-full animate-pulse bg-surface" />;
}

export function EmergencyRow() {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3">
      <p className="flex-1 text-sm text-muted-foreground">{t('emergency.notice')}</p>
      <a
        href="tel:112"
        className="pressable flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-destructive px-4 text-sm font-bold text-destructive-foreground"
      >
        <Phone className="size-4" />
        {t('emergency.call')}
      </a>
    </div>
  );
}

/** Keeps the sheet's main action in reach while its content scrolls. */
export function StickyAction({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-5 mt-auto -mb-8 border-t bg-card/95 px-5 pt-3 pb-5 backdrop-blur">
      {children}
    </div>
  );
}
