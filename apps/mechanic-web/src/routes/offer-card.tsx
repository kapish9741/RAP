import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bike, Car } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BookingMechanicView, OfferView } from '@roadside/contracts';
import { formatInr } from '@roadside/i18n';
import { Alert, Badge, Button, json } from '@roadside/ui';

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

  return (
    <div
      role="alertdialog"
      aria-label={t('offer.title')}
      className="fixed inset-0 z-50 flex flex-col justify-end bg-background/80 p-4 backdrop-blur sm:items-center sm:justify-center"
    >
      <div className="grid w-full max-w-md gap-4 rounded-xl border bg-card p-5 shadow-lg">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{t('offer.title')}</h2>
          <Badge variant={seconds <= 10 ? 'destructive' : 'outline'} className="tabular-nums">
            {t('offer.expiresIn', { s: seconds })}
          </Badge>
        </div>
        <div className="grid gap-1">
          <p className="text-xl font-semibold">
            {lng === 'hi' ? offer.category.nameHi : offer.category.nameEn}
          </p>
          <p className="text-muted-foreground">
            {offer.vehicleType === 'BIKE' ? (
              <Bike className="inline size-4" />
            ) : (
              <Car className="inline size-4" />
            )}{' '}
            · {t('offer.distance', { km: (offer.distanceM / 1000).toFixed(1) })} ·{' '}
            {t('offer.eta', { min: Math.max(1, Math.round(offer.etaS / 60)) })}
            {offer.etaSource === 'APPROX' ? ` (${t('offer.approx')})` : ''}
          </p>
          {offer.requiresTowing ? <Badge variant="warning">{t('offer.towing')}</Badge> : null}
        </div>
        <div className="flex items-baseline justify-between rounded-lg border p-3">
          <span className="text-sm text-muted-foreground">{t('offer.earnings')}</span>
          <span className="text-2xl font-semibold tabular-nums">
            {formatInr(offer.estEarningsPaise, lng)}
          </span>
        </div>
        {accept.isError ? <Alert variant="destructive">{t('offer.taken')}</Alert> : null}
        <div className="grid grid-cols-2 gap-3">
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
