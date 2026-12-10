import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, Phone, Star } from 'lucide-react';
import { Suspense, lazy, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';

import type { BookingCustomerView, RequestView } from '@roadside/contracts';
import { formatDateTime, formatInr } from '@roadside/i18n';
import {
  Alert,
  Button,
  ConnectionIndicator,
  DemoBadge,
  Field,
  Textarea,
  cn,
  json,
  usePushSubscription,
  useRealtime,
  useTheme,
} from '@roadside/ui';

import { api, apiUrl } from '../lib/config.js';
import { mapAssetsUrl, tilesUrl } from '../lib/map-config.js';
import { clearTracked, guestHeaders, loadTracked, newIdempotencyKey } from '../lib/session.js';
import { BookingMoney } from './booking-money.js';
import { EmergencyRow, MapPlaceholder, MapScreen } from './map-screen.js';

const MapView = lazy(() => import('@roadside/ui/map'));
const SONIPAT = { lat: 28.9931, lng: 77.0151 };
const BEFORE_SERVICE = ['ASSIGNED', 'EN_ROUTE', 'ARRIVED'];
// Display only: which of the four progress segments a status falls in.
const PROGRESS_STAGE: Partial<Record<string, number>> = {
  ASSIGNED: 0,
  EN_ROUTE: 1,
  ARRIVED: 2,
  IN_SERVICE: 3,
  VEHICLE_LOADED: 3,
  IN_TRANSIT_TO_GARAGE: 3,
  DELIVERED: 3,
  COMPLETED: 4,
  CLOSED: 4,
};

function BookingProgress({ status }: { status: string }) {
  const stage = PROGRESS_STAGE[status];
  if (stage === undefined) return null;
  return (
    <div className="grid grid-cols-4 gap-1.5" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className={cn(
            'h-1.5 rounded-full bg-border transition-colors duration-500',
            i < stage && 'bg-success',
            i === stage && 'animate-shimmer bg-primary',
          )}
        />
      ))}
    </div>
  );
}

function useDark() {
  const { theme } = useTheme();
  return (
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  );
}

/** Opt-in for status alerts while this tab is in the background (ADR-0008). */
function NotifyCard({ requestId }: { requestId: string }) {
  const { t, i18n } = useTranslation();
  const getPublicKey = useCallback(
    async () => (await api<{ publicKey: string | null }>('/v1/push/public-key')).publicKey,
    [],
  );
  const register = useCallback(
    (sub: PushSubscriptionJSON & { locale: 'en' | 'hi' }) =>
      api<void>('/v1/push/subscriptions', {
        ...json('POST', { endpoint: sub.endpoint, keys: sub.keys, locale: sub.locale }),
        headers: guestHeaders(requestId),
      }),
    [requestId],
  );
  const push = usePushSubscription({
    getPublicKey,
    register,
    locale: i18n.language === 'hi' ? 'hi' : 'en',
  });
  if (push.support === 'granted' || push.support === 'unsupported') return null;
  if (push.support === 'needs-install')
    return <p className="text-xs text-muted-foreground">{t('notifications.iosInstall')}</p>;
  if (push.support === 'denied') return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
      <span className="text-muted-foreground">{t('notifications.why')}</span>
      <Button size="sm" variant="outline" onClick={() => void push.enable()} disabled={push.busy}>
        <BellRing />
        {t('notifications.enable')}
      </Button>
    </div>
  );
}

function MechanicCard({ booking }: { booking: BookingCustomerView }) {
  const { t } = useTranslation('customer');
  const m = booking.mechanic;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="size-16 shrink-0 overflow-hidden rounded-full border-2 border-primary bg-accent ring-4 ring-primary/10">
        {m.photoUrl ? <img src={m.photoUrl} alt="" className="size-full object-cover" /> : null}
      </div>
      <div className="grid min-w-0 flex-1 gap-0.5">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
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
        <Button asChild size="lg" className="w-full sm:w-auto">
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

  const [stale, setStale] = useState(false);
  const bookingId = queryClient.getQueryData<RequestView>(['request', id])?.booking?.id;
  const tracked = loadTracked();
  // Socket pushes trigger refetches; the REST view stays the source of truth (architecture §8.1).
  const { state: connection } = useRealtime({
    apiUrl,
    enabled: Boolean(id),
    guestToken: tracked?.requestId === id ? tracked.guestToken : null,
    rooms: [`request:${id}`, ...(bookingId ? [`booking:${bookingId}`] : [])],
    onConnect: () => void queryClient.invalidateQueries({ queryKey: ['request', id] }),
    subscribe: (socket) => {
      const refresh = () => {
        setStale(false);
        void queryClient.invalidateQueries({ queryKey: ['request', id] });
      };
      socket.on('request:status', refresh);
      socket.on('booking:status', refresh);
      socket.on('booking:mechanic_stale', () => setStale(true));
      // Move the mechanic marker immediately; the next fetch brings a fresh ETA.
      socket.on('booking:location', (p) => {
        setStale(false);
        queryClient.setQueryData<RequestView>(['request', id], (old) =>
          old?.booking
            ? {
                ...old,
                booking: { ...old.booking, mechanicLocation: { lat: p.lat, lng: p.lng, at: p.at } },
              }
            : old,
        );
      });
    },
  });
  const live = connection === 'connected';
  const request = useQuery({
    queryKey: ['request', id],
    queryFn: () => api<RequestView>(`/v1/service-requests/${id}`, { headers: guestHeaders(id) }),
    // With a live socket we only need occasional refreshes (ETA); without one, poll.
    refetchInterval: (q) =>
      q.state.data && !q.state.data.isActive && q.state.data.booking?.status !== 'COMPLETED'
        ? false
        : live
          ? 15_000
          : 3_000,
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

  const map = (
    <Suspense fallback={<MapPlaceholder />}>
      <MapView
        className="size-full rounded-none border-0"
        controls={false}
        center={request.data?.booking?.mechanicLocation ?? request.data?.pickup ?? SONIPAT}
        zoom={15}
        fitToMarkers={Boolean(request.data?.booking?.mechanicLocation)}
        markers={
          request.data
            ? [
                { id: 'pickup', tone: 'customer' as const, ...request.data.pickup },
                ...(request.data.booking?.mechanicLocation
                  ? [
                      {
                        id: 'mechanic',
                        tone: 'mechanic' as const,
                        ...request.data.booking.mechanicLocation,
                      },
                    ]
                  : []),
              ]
            : []
        }
        tilesUrl={tilesUrl}
        assetsUrl={mapAssetsUrl}
        dark={dark}
        lang={lng}
      />
    </Suspense>
  );

  if (request.isPending)
    return (
      <MapScreen map={map}>
        <p className="text-muted-foreground">{t('common:status.loading')}</p>
      </MapScreen>
    );
  if (request.isError || !request.data)
    return (
      <MapScreen map={map}>
        <Alert variant="destructive">{t('common:status.error')}</Alert>
      </MapScreen>
    );
  const r = request.data;
  const b = r.booking;
  const startOver = () => {
    clearTracked();
    void navigate('/help');
  };

  if (r.status === 'CREATED' || r.status === 'SEARCHING') {
    return (
      <MapScreen map={map}>
        <div className="animate-rise flex items-start justify-between gap-3 [animation-delay:100ms]">
          <div className="grid gap-1">
            <h1 className="text-2xl leading-tight font-extrabold tracking-tight">
              {t('request.track.searching')}
            </h1>
            <p className="text-sm text-muted-foreground">{t('request.track.searchingBody')}</p>
          </div>
          <ConnectionIndicator state={connection} />
        </div>
        <div className="animate-shimmer h-1.5 rounded-full bg-primary" aria-hidden />
        <NotifyCard requestId={id} />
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
          <Button
            variant="outline"
            className="text-destructive"
            onClick={() => setConfirmCancel(true)}
          >
            {t('request.track.cancel')}
          </Button>
        )}
        <div className="mt-auto">
          <EmergencyRow />
        </div>
      </MapScreen>
    );
  }

  if (r.status === 'NO_MECHANIC_FOUND') {
    return (
      <MapScreen map={map}>
        <div className="animate-rise grid gap-1 [animation-delay:100ms]">
          <h1 className="text-2xl leading-tight font-extrabold tracking-tight">
            {t('request.track.noMechanic')}
          </h1>
          <p className="text-sm text-muted-foreground">{t('request.track.noMechanicBody')}</p>
        </div>
        <Button size="lg" onClick={() => retry.mutate()} disabled={retry.isPending}>
          {t('request.track.retry')}
        </Button>
        <Button variant="outline" onClick={startOver}>
          {t('request.track.changeProblem')}
        </Button>
        <Alert>{t('request.track.unsafe')}</Alert>
        <div className="mt-auto">
          <EmergencyRow />
        </div>
      </MapScreen>
    );
  }

  if (r.status === 'CANCELLED_BY_CUSTOMER' || !b) {
    return (
      <MapScreen map={map}>
        <h1 className="animate-rise text-2xl font-extrabold tracking-tight">
          {t('request.track.cancelled')}
        </h1>
        <Button size="lg" onClick={startOver}>
          {t('request.track.newRequest')}
        </Button>
      </MapScreen>
    );
  }

  const cancellable = BEFORE_SERVICE.includes(b.status);
  const etaMin = b.eta ? Math.max(1, Math.round(b.eta.durationS / 60)) : null;
  const finished = b.status === 'COMPLETED' || b.status === 'CLOSED';

  return (
    <MapScreen map={map}>
      <div className="animate-rise flex items-end justify-between gap-3 [animation-delay:100ms]">
        <div className="grid gap-0.5">
          <p className="text-xs font-bold tracking-[0.08em] text-primary uppercase">
            {t(`request.track.statuses.${b.status}`)}
          </p>
          <h1 className="text-[26px] leading-tight font-extrabold tracking-tight">
            {finished
              ? t('request.track.completed')
              : etaMin
                ? t('request.track.eta', { min: etaMin })
                : t('request.track.assigned')}
          </h1>
          {!finished && etaMin ? (
            <p className="text-sm text-muted-foreground">{t('request.track.assigned')}</p>
          ) : null}
        </div>
        {!finished && b.eta?.source === 'APPROX' ? (
          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
            {t('request.track.etaApprox')}
          </span>
        ) : null}
      </div>
      <BookingProgress status={b.status} />

      <div className="animate-rise [animation-delay:180ms]">
        <MechanicCard booking={b} />
      </div>
      {stale ? <Alert>{t('request.track.mechanicStale')}</Alert> : null}
      <ConnectionIndicator state={connection} />
      {b.startPin ? (
        <div className="animate-rise flex items-center justify-between gap-3 rounded-2xl border border-primary/15 bg-accent/60 p-4 [animation-delay:240ms]">
          <div className="grid gap-0.5">
            <p className="text-sm font-bold">{t('request.track.pin')}</p>
            <p className="text-xs text-muted-foreground">{t('request.track.pinHint')}</p>
          </div>
          <p className="flex gap-1.5" aria-live="polite" aria-label={b.startPin}>
            {b.startPin.split('').map((digit, i) => (
              <span
                key={`${i}-${digit}`}
                aria-hidden
                className="animate-digit grid h-12 w-9 place-items-center rounded-xl border-[1.5px] border-primary/20 bg-background text-2xl font-extrabold text-primary tabular-nums"
                style={{ animationDelay: `${400 + i * 100}ms` }}
              >
                {digit}
              </span>
            ))}
          </p>
        </div>
      ) : null}

      <BookingMoney booking={b} requestId={id} estimate={r.estimate} onChange={refresh} />

      <details className="group rounded-2xl border px-4 py-3">
        <summary className="cursor-pointer text-sm font-semibold">
          {t('request.track.timeline')}
        </summary>
        <ol className="mt-3 grid gap-2 text-sm">
          {b.timeline.map((e) => (
            <li key={`${e.status}-${e.at}`} className="flex justify-between gap-4">
              <span>{t(`request.track.statuses.${e.status}`)}</span>
              <span className="text-muted-foreground">{formatDateTime(new Date(e.at), lng)}</span>
            </li>
          ))}
        </ol>
      </details>

      {cancellable ? (
        confirmCancel ? (
          <div className="grid gap-3">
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
              variant="destructive"
              onClick={() => cancelBooking.mutate(b.id)}
              disabled={cancelBooking.isPending || reason.trim().length < 3}
            >
              {t('request.track.cancel')}
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            className="text-destructive"
            onClick={() => setConfirmCancel(true)}
          >
            {t('request.track.cancel')}
          </Button>
        )
      ) : null}

      {finished || b.status.startsWith('CANCELLED') ? (
        <Button asChild variant="outline">
          <Link to="/" onClick={() => clearTracked()}>
            {t('request.track.newRequest')}
          </Link>
        </Button>
      ) : null}
      <div className="mt-auto pt-2">
        <EmergencyRow />
      </div>
    </MapScreen>
  );
}
