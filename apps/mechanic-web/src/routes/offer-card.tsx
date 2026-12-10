import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bike, Car } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BookingMechanicView, OfferView } from '@roadside/contracts';
import { formatInr } from '@roadside/i18n';
import { Alert, Badge, Button, cn, json } from '@roadside/ui';

import { api } from '../lib/config.js';
import { idempotencyHeader } from '../lib/idempotency.js';

/**
 * Full-screen incoming offer with a countdown derived from the server clock, so a wrong phone
 * clock can't make an expired offer look open (architecture §13.2).
 */
export function OfferCard({ offer, receivedAt }: { offer: OfferView; receivedAt: number }) {
  const { t, i18n } = useTranslation('mechanic');
  const queryClient = useQueryClient();
  const skew = Date.parse(offer.serverNow) - receivedAt;
  const remaining = () =>
    Math.max(0, Math.round((Date.parse(offer.expiresAt) - (Date.now() + skew)) / 1000));
  const [seconds, setSeconds] = useState(remaining);
  const [total] = useState(() => Math.max(1, remaining()));
  useEffect(() => {
    const timer = setInterval(() => setSeconds(remaining()), 500);
    return () => clearInterval(timer);
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['offers'] });
    await queryClient.invalidateQueries({ queryKey: ['active-booking'] });
  };
  const accept = useMutation({
    mutationFn: () =>
      api<BookingMechanicView>(`/v1/offers/${offer.id}/accept`, {
        ...json('POST'),
        headers: idempotencyHeader(),
      }),
    onSuccess: refresh,
    onError: refresh,
  });
  const reject = useMutation({
    mutationFn: () =>
      api<unknown>(`/v1/offers/${offer.id}/reject`, {
        ...json('POST', {}),
        headers: idempotencyHeader(),
      }),
    onSuccess: refresh,
  });
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const RING = 2 * Math.PI * 26;

  return (
    <div
      role="alertdialog"
      aria-label={t('offer.title')}
      className="fixed inset-0 z-50 flex flex-col justify-end bg-foreground/30 p-4 backdrop-blur-sm sm:items-center sm:justify-center"
    >
      <div className="animate-sheet grid w-full max-w-md gap-4 rounded-3xl border bg-card p-4 shadow-2xl">
        <div className="flex items-center justify-between gap-4 rounded-2xl bg-primary p-5 text-primary-foreground shadow-[0_12px_28px_-10px_color-mix(in_oklab,var(--primary)_60%,transparent)]">
          <div className="grid gap-1">
            <h2 className="text-xs font-bold tracking-[0.12em] uppercase opacity-85">
              {t('offer.title')}
            </h2>
            <p className="text-3xl leading-tight font-extrabold tracking-tight">
              {lng === 'hi' ? offer.category.nameHi : offer.category.nameEn}
            </p>
            <p className="text-sm opacity-85">
              {offer.vehicleType === 'BIKE' ? (
                <Bike className="inline size-4" />
              ) : (
                <Car className="inline size-4" />
              )}{' '}
              · {t('offer.distance', { km: (offer.distanceM / 1000).toFixed(1) })} ·{' '}
              {t('offer.eta', { min: Math.max(1, Math.round(offer.etaS / 60)) })}
              {offer.etaSource === 'APPROX' ? ` (${t('offer.approx')})` : ''}
            </p>
          </div>
          <div className="relative size-16 shrink-0">
            <svg viewBox="0 0 60 60" className="size-16 -rotate-90" aria-hidden>
              <circle
                cx="30"
                cy="30"
                r="26"
                fill="none"
                strokeWidth="5"
                className="stroke-white/25"
              />
              <circle
                cx="30"
                cy="30"
                r="26"
                fill="none"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={RING}
                strokeDashoffset={RING * (1 - seconds / total)}
                className={cn(
                  'transition-[stroke-dashoffset] duration-500 ease-linear',
                  seconds <= 10 ? 'stroke-amber-300' : 'stroke-white',
                )}
              />
            </svg>
            <span
              className="absolute inset-0 grid place-items-center text-lg font-extrabold tabular-nums"
              aria-label={t('offer.expiresIn', { s: seconds })}
            >
              {seconds}
            </span>
          </div>
        </div>
        {offer.requiresTowing ? (
          <Badge variant="warning" className="justify-self-start">
            {t('offer.towing')}
          </Badge>
        ) : null}
        <div className="animate-rise flex items-baseline justify-between rounded-2xl border border-primary/15 bg-accent/60 p-4 [animation-delay:120ms]">
          <span className="text-sm text-muted-foreground">{t('offer.earnings')}</span>
          <span className="text-2xl font-extrabold tabular-nums">
            {formatInr(offer.estEarningsPaise, lng)}
          </span>
        </div>
        {accept.isError ? <Alert variant="destructive">{t('offer.taken')}</Alert> : null}
        <div className="animate-rise grid grid-cols-2 gap-3 [animation-delay:200ms]">
          <Button
            size="xl"
            variant="outline"
            onClick={() => reject.mutate()}
            disabled={reject.isPending || accept.isPending}
          >
            {t('offer.reject')}
          </Button>
          <Button
            size="xl"
            className="animate-ping-soft"
            onClick={() => accept.mutate()}
            disabled={seconds === 0 || accept.isPending}
          >
            {t('offer.accept')}
          </Button>
        </div>
      </div>
    </div>
  );
}
