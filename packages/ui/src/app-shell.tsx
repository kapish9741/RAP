import { Phone } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from './components/button.js';
import { LanguageToggle } from './i18n.js';
import { ThemeToggle } from './theme.js';

export function AppShell({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 border-b bg-background/90 backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4">
          <span className="flex items-center gap-2 text-base font-extrabold tracking-tight">
            <span aria-hidden className="size-2.5 rounded-full bg-primary" />
            {title}
          </span>
          <div className="flex items-center gap-1">
            {actions}
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-6">{children}</main>
    </div>
  );
}

/** Required on the request screen: this is not an emergency service (product overview §1). */
export function EmergencyNotice() {
  const { t } = useTranslation();
  return (
    <div className="animate-rise flex flex-col gap-3 rounded-2xl border bg-card p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
      <p className="text-muted-foreground">{t('emergency.notice')}</p>
      <Button asChild variant="destructive" size="lg" className="shrink-0 rounded-full">
        <a href="tel:112">
          <Phone />
          {t('emergency.call')}
        </a>
      </Button>
    </div>
  );
}

export function CenteredPage({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 items-start justify-center pt-6 sm:items-center sm:pt-0">
      {children}
    </div>
  );
}
