import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Navigation, Phone } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BookingMechanicView } from '@roadside/contracts';
import { formatInr } from '@roadside/i18n';
import {
  Alert,
  ApiRequestError,
  Badge,
  Button,
  DemoBadge,
  Field,
  Input,
  Section,
  Textarea,
  json,
} from '@roadside/ui';

import { api } from '../lib/config.js';
import { idempotencyHeader } from '../lib/idempotency.js';
import { JobMoney } from './job-money.js';

function navigateUrl(p: { lat: number; lng: number }) {
  return `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=driving`;
}

/** The current job: contact, navigation, the next status buttons in order, PIN entry, cancel. */
export function JobPanel({ booking }: { booking: BookingMechanicView }) {
  const { t, i18n } = useTranslation(['mechanic', 'customer', 'common']);
  const queryClient = useQueryClient();
  const [pin, setPin] = useState('');
  const [reason, setReason] = useState('');
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const set = (b: BookingMechanicView) =>
    queryClient.setQueryData(['active-booking'], { booking: b });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['active-booking'] });

  const transition = useMutation({
    mutationFn: (event: string) =>
      api<BookingMechanicView>(`/v1/bookings/${booking.id}/transitions`, {
        ...json('POST', { event }),
        headers: idempotencyHeader(),
      }),
    onSuccess: (b) =>
      b.status === 'COMPLETED' || b.status === 'CUSTOMER_UNREACHABLE' ? refresh() : set(b),
  });
  const submitPin = useMutation({
    mutationFn: () =>
      api<BookingMechanicView>(`/v1/bookings/${booking.id}/pin`, json('POST', { pin })),
    onSuccess: set,
    onError: () => {
      setPin('');
      refresh();
    },
  });
  const cancel = useMutation({
    mutationFn: () =>
      api<unknown>(`/v1/bookings/${booking.id}/cancel`, {
        ...json('POST', { reason }),
        headers: idempotencyHeader(),
      }),
    onSuccess: refresh,
  });

  const pinError = submitPin.error instanceof ApiRequestError ? submitPin.error.code : null;
  const target =
    booking.status === 'VEHICLE_LOADED' || booking.status === 'IN_TRANSIT_TO_GARAGE'
      ? (booking.dropoff ?? booking.pickup)
      : booking.pickup;
  const beforeService = ['ASSIGNED', 'EN_ROUTE', 'ARRIVED'].includes(booking.status);

  return (
    <div className="grid gap-4">
      <Section
        title={
          <span className="flex items-center gap-2">
            {lng === 'hi' ? booking.category.nameHi : booking.category.nameEn}
            <Badge variant="outline">
              {t(`customer:request.track.statuses.${booking.status}`)}
            </Badge>
            {booking.isSimulated ? <DemoBadge /> : null}
          </span>
        }
        description={`${t('job.price')}: ${formatInr(booking.estimate.totalPaise, lng)}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">{t('job.customer')}</p>
            <p className="font-medium">{booking.customer.name}</p>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline" size="lg">
              <a href={`tel:${booking.customer.phoneE164}`}>
                <Phone />
                {t('job.call')}
              </a>
            </Button>
            <Button asChild size="lg">
              <a href={navigateUrl(target)} target="_blank" rel="noreferrer">
                <Navigation />
                {t('job.navigate')}
              </a>
            </Button>
          </div>
        </div>
        {booking.landmark ? (
          <p className="text-sm">
            <span className="text-muted-foreground">{t('job.landmark')}: </span>
            {booking.landmark}
          </p>
        ) : null}
        {booking.description ? (
          <p className="text-sm">
            <span className="text-muted-foreground">{t('job.notes')}: </span>
            {booking.description}
          </p>
        ) : null}
        {booking.dropoff ? (
          <p className="text-sm">
            <span className="text-muted-foreground">{t('job.dropoff')}: </span>
            {booking.dropoff.label}
          </p>
        ) : null}
      </Section>

      {booking.status === 'ARRIVED' ? (
        <Section title={t('job.pin')}>
          {pinError === 'PIN_INCORRECT' ? (
            <Alert variant="destructive">{t('job.pinWrong', { n: booking.pinAttemptsLeft })}</Alert>
          ) : null}
          {booking.pinLocked || pinError === 'PIN_LOCKED' ? (
            <Alert variant="destructive">{t('job.pinLocked')}</Alert>
          ) : null}
          <Field id="pin" label={t('job.pin')}>
            <Input
              id="pin"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={4}
              className="h-14 text-center font-mono text-2xl tracking-[0.5em]"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            />
          </Field>
          <Button
            size="xl"
            disabled={pin.length !== 4 || booking.pinLocked || submitPin.isPending}
            onClick={() => submitPin.mutate()}
          >
            {t('job.pinSubmit')}
          </Button>
        </Section>
      ) : null}

      <div className="grid gap-2">
        {booking.allowedEvents.map((event) => (
          <Button
            key={event}
            size={event === 'MARK_UNREACHABLE' ? 'default' : 'xl'}
            variant={event === 'MARK_UNREACHABLE' ? 'outline' : 'default'}
            disabled={transition.isPending}
            onClick={() => transition.mutate(event)}
          >
            {t(`job.events.${event}`)}
          </Button>
        ))}
        {transition.isError ? (
          <Alert variant="destructive">{t('common:status.error')}</Alert>
        ) : null}
        {booking.allowedEvents.includes('MARK_UNREACHABLE') ? (
          <p className="text-xs text-muted-foreground">{t('job.unreachableHint')}</p>
        ) : null}
      </div>

      <JobMoney booking={booking} />

      {beforeService ? (
        <Section title={t('job.cancel')}>
          <Field id="reason" label={t('job.cancelReason')}>
            <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button
            variant="outline"
            disabled={reason.trim().length < 3 || cancel.isPending}
            onClick={() => cancel.mutate()}
          >
            {t('job.cancel')}
          </Button>
        </Section>
      ) : null}
    </div>
  );
}
