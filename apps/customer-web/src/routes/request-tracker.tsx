import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Phone, Star } from 'lucide-react';
import { Suspense, lazy, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';

import type { BookingCustomerView, RequestView } from '@roadside/contracts';
import { formatDateTime, formatInr } from '@roadside/i18n';
import {
  Alert,
  Badge,
  Button,
  DemoBadge,
  EmergencyNotice,
  Field,
  Section,
  Textarea,
  json,
  useTheme,
} from '@roadside/ui';

import { api } from '../lib/config.js';
import { mapAssetsUrl, tilesUrl } from '../lib/map-config.js';
import { clearTracked, guestHeaders, newIdempotencyKey } from '../lib/session.js';

const MapView = lazy(() => import('@roadside/ui/map'));
const BEFORE_SERVICE = ['ASSIGNED', 'EN_ROUTE', 'ARRIVED'];

function useDark() {
  const { theme } = useTheme();
  return (
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  );
}

function MechanicCard({ booking }: { booking: BookingCustomerView }) {
  const { t } = useTranslation('customer');
  const m = booking.mechanic;
  return (
    <div className="flex items-center gap-4">
      <div className="size-16 shrink-0 overflow-hidden rounded-full border bg-muted">
        {m.photoUrl ? <img src={m.photoUrl} alt="" className="size-full object-cover" /> : null}
      </div>
      <div className="grid flex-1 gap-0.5">
        <p className="flex items-center gap-2 font-semibold">
          {m.displayName}
          {m.isSimulated ? <DemoBadge label={t('request.track.demo')} /> : null}
        </p>
        <p className="flex items-center gap-1 text-sm text-muted-foreground">
          <Star className="size-3.5" />{' '}
          {m.ratingCount > 0 ? `${m.ratingAvg.toFixed(1)} (${m.ratingCount})` : '—'}
        </p>
        <p className="text-sm text-muted-foreground">
          {[m.ownVehicleDesc, m.ownVehicleReg].filter(Boolean).join(' · ')}
        </p>
      </div>
      {m.phoneE164 ? (
        <Button asChild size="lg">
          <a href={`tel:${m.phoneE164}`}>
            <Phone />
            {t('request.track.call')}
          </a>
        </Button>
      ) : null}
    </div>
  );
}

export function RequestTrackerPage() {
  const { t, i18n } = useTranslation(['customer', 'common']);
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const dark = useDark();
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const [reason, setReason] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);

  // Polling every 3 s keeps state authoritative; Phase 5 adds socket pushes on top.
  const request = useQuery({
    queryKey: ['request', id],
    queryFn: () => api<RequestView>(`/v1/service-requests/${id}`, { headers: guestHeaders(id) }),
    refetchInterval: (q) =>
      q.state.data && !q.state.data.isActive && q.state.data.booking?.status !== 'COMPLETED'
        ? false
        : 3000,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['request', id] });
  const post = (path: string, body?: unknown) =>
    api<unknown>(path, {
      ...json('POST', body),
      headers: { ...guestHeaders(id), 'idempotency-key': newIdempotencyKey() },
    });
  const cancelSearch = useMutation({
    mutationFn: () => post(`/v1/service-requests/${id}/cancel`, { reason: reason || 'cancelled' }),
    onSuccess: refresh,
  });
  const retry = useMutation({
    mutationFn: () => post(`/v1/service-requests/${id}/retry`),
    onSuccess: refresh,
  });
  const cancelBooking = useMutation({
    mutationFn: (bookingId: string) =>
      post(`/v1/bookings/${bookingId}/cancel`, { reason: reason || 'cancelled by customer' }),
    onSuccess: refresh,
  });

  if (request.isPending)
    return <p className="text-muted-foreground">{t('common:status.loading')}</p>;
  if (request.isError || !request.data)
    return <Alert variant="destructive">{t('common:status.error')}</Alert>;
  const r = request.data;
  const b = r.booking;
  const startOver = () => {
    clearTracked();
    void navigate('/help');
  };

  if (r.status === 'CREATED' || r.status === 'SEARCHING') {
    return (
      <div className="mx-auto grid w-full max-w-xl gap-4">
        <Section
          title={t('request.track.searching')}
          description={t('request.track.searchingBody')}
        >
          <div className="h-1 overflow-hidden rounded bg-muted">
            <div className="h-full w-1/3 animate-[pulse_1.5s_ease-in-out_infinite] bg-primary" />
          </div>
          {confirmCancel ? (
            <>
              <Field id="reason" label={t('request.track.cancelReason')}>
                <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <Button
                variant="destructive"
                onClick={() => cancelSearch.mutate()}
                disabled={cancelSearch.isPending}
              >
                {t('request.track.cancel')}
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={() => setConfirmCancel(true)}>
              {t('request.track.cancel')}
            </Button>
          )}
        </Section>
        <EmergencyNotice />
      </div>
    );
  }

  if (r.status === 'NO_MECHANIC_FOUND') {
    return (
      <div className="mx-auto grid w-full max-w-xl gap-4">
        <Section
          title={t('request.track.noMechanic')}
          description={t('request.track.noMechanicBody')}
        >
          <Button size="lg" onClick={() => retry.mutate()} disabled={retry.isPending}>
            {t('request.track.retry')}
          </Button>
          <Button variant="outline" onClick={startOver}>
            {t('request.track.changeProblem')}
          </Button>
          <Alert>{t('request.track.unsafe')}</Alert>
        </Section>
        <EmergencyNotice />
      </div>
    );
  }

  if (r.status === 'CANCELLED_BY_CUSTOMER' || !b) {
    return (
      <Section title={t('request.track.cancelled')}>
        <Button onClick={startOver}>{t('request.track.newRequest')}</Button>
      </Section>
    );
  }

  const cancellable = BEFORE_SERVICE.includes(b.status);
  const etaMin = b.eta ? Math.max(1, Math.round(b.eta.durationS / 60)) : null;
  const markers = [
    { id: 'pickup', tone: 'customer' as const, ...r.pickup },
    ...(b.mechanicLocation
      ? [{ id: 'mechanic', tone: 'mechanic' as const, ...b.mechanicLocation }]
      : []),
  ];
  const finished = b.status === 'COMPLETED' || b.status === 'CLOSED';

  return (
    <div className="mx-auto grid w-full max-w-xl gap-4">
      <Section
        title={finished ? t('request.track.completed') : t('request.track.assigned')}
        description={
          etaMin
            ? `${t('request.track.eta', { min: etaMin })} ${b.eta?.source === 'APPROX' ? t('request.track.etaApprox') : ''}`
            : undefined
        }
      >
        <MechanicCard booking={b} />
        {b.startPin ? (
          <div className="grid gap-1 rounded-lg border p-4 text-center">
            <p className="text-sm text-muted-foreground">{t('request.track.pin')}</p>
            <p className="font-mono text-5xl font-semibold tracking-[0.3em]" aria-live="polite">
              {b.startPin}
            </p>
            <p className="text-xs text-muted-foreground">{t('request.track.pinHint')}</p>
          </div>
        ) : null}
        <Badge variant="outline" className="justify-self-start">
          {t(`request.track.statuses.${b.status}`)}
        </Badge>
      </Section>

      {!finished ? (
        <Suspense fallback={<div className="h-64 animate-pulse rounded-lg border bg-muted" />}>
          <MapView
            className="h-64"
            center={b.mechanicLocation ?? r.pickup}
            zoom={14}
            fitToMarkers
            markers={markers}
            tilesUrl={tilesUrl}
            assetsUrl={mapAssetsUrl}
            dark={dark}
            lang={lng}
          />
        </Suspense>
      ) : null}

      <Section title={t('request.steps.review')}>
        <ol className="grid gap-2 text-sm">
          {b.timeline.map((e) => (
            <li key={`${e.status}-${e.at}`} className="flex justify-between gap-4">
              <span>{t(`request.track.statuses.${e.status}`)}</span>
              <span className="text-muted-foreground">{formatDateTime(new Date(e.at), lng)}</span>
            </li>
          ))}
        </ol>
      </Section>

      {cancellable ? (
        <Section title={t('request.track.cancel')}>
          {b.status !== 'ASSIGNED' && r.estimate.cancellationFeePaise > 0 ? (
            <Alert>
              {t('request.track.cancelFeeWarning', {
                amount: formatInr(r.estimate.cancellationFeePaise, lng),
              })}
            </Alert>
          ) : null}
          <Field id="cancel-reason" label={t('request.track.cancelReason')}>
            <Textarea
              id="cancel-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <Button
            variant="outline"
            onClick={() => cancelBooking.mutate(b.id)}
            disabled={cancelBooking.isPending || reason.trim().length < 3}
          >
            {t('request.track.cancel')}
          </Button>
        </Section>
      ) : null}

      {finished || b.status.startsWith('CANCELLED') ? (
        <Button asChild variant="outline">
          <Link to="/" onClick={() => clearTracked()}>
            {t('request.track.newRequest')}
          </Link>
        </Button>
      ) : null}
      <EmergencyNotice />
    </div>
  );
}
