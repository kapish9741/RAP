import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Power } from 'lucide-react';
import { Suspense, lazy, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  BookingMechanicView,
  LocationAck,
  MechanicProfile,
  OfferView,
  PresenceState,
} from '@roadside/contracts';
import { formatDateTime } from '@roadside/i18n';
import { Alert, Badge, Button, Section, json, useTheme } from '@roadside/ui';

import { api } from '../lib/config.js';
import { useGeolocation } from '../lib/geolocation.js';
import { mapAssetsUrl, tilesUrl } from '../lib/map-config.js';
import { JobPanel } from './job-panel.js';
import { OfferCard } from './offer-card.js';

const MapView = lazy(() => import('@roadside/ui/map'));

/** Client cadence (architecture §6.2): 25 s idle, 5 s while driving. The server throttles too. */
const IDLE_EVERY_MS = 25_000;
const MOVING_EVERY_MS = 5_000;

export function DutyView({ profile }: { profile: MechanicProfile }) {
  const { t, i18n } = useTranslation('mechanic');
  const { theme } = useTheme();
  const queryClient = useQueryClient();
  const presence = useQuery({
    queryKey: ['presence'],
    queryFn: () => api<PresenceState>('/v1/mechanic/presence'),
    refetchInterval: 60_000,
  });
  const online = presence.data?.online ?? false;
  const geo = useGeolocation(online);
  const active = useQuery({
    queryKey: ['active-booking'],
    queryFn: () => api<{ booking: BookingMechanicView | null }>('/v1/mechanic/bookings/active'),
    refetchInterval: 5_000,
  });
  const booking = active.data?.booking ?? null;
  // Offers are polled every 3 s while online and free; Phase 5 adds socket + Web Push delivery.
  const offers = useQuery({
    queryKey: ['offers'],
    enabled: online && !booking,
    queryFn: async () => ({
      offers: await api<OfferView[]>('/v1/mechanic/offers'),
      receivedAt: Date.now(),
    }),
    refetchInterval: 3_000,
  });
  const offer = offers.data?.offers[0];
  const moving = booking?.status === 'EN_ROUTE' || booking?.status === 'IN_TRANSIT_TO_GARAGE';
  const sendEvery = moving ? MOVING_EVERY_MS : IDLE_EVERY_MS;

  const toggle = useMutation({
    mutationFn: async (goOnline: boolean) =>
      goOnline
        ? api<PresenceState>(
            '/v1/mechanic/presence',
            json('POST', { online: true, fix: await geo.current() }),
          )
        : api<PresenceState>('/v1/mechanic/presence', json('POST', { online: false })),
    onSuccess: (state) => queryClient.setQueryData(['presence'], state),
  });

  // Send the latest fix on a steady cadence while online. Fixes double as heartbeats.
  const latest = useRef(geo.fix);
  useEffect(() => {
    latest.current = geo.fix;
  }, [geo.fix]);
  useEffect(() => {
    if (!online) return;
    const timer = setInterval(() => {
      const fix = latest.current;
      if (!fix) return;
      void api<LocationAck>('/v1/mechanic/location', json('POST', fix))
        .then((ack) => queryClient.setQueryData(['presence'], ack.presence))
        .catch(() => undefined); // transient network errors: the next tick retries
    }, sendEvery);
    return () => clearInterval(timer);
  }, [online, queryClient, sendEvery]);

  const dark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const here = geo.fix ?? profile.baseLocation;
  const lng = i18n.language === 'hi' ? 'hi' : 'en';

  if (booking) return <JobPanel booking={booking} />;

  return (
    <div className="grid max-w-3xl gap-4">
      {offer && offers.data ? (
        <OfferCard key={offer.id} offer={offer} receivedAt={offers.data.receivedAt} />
      ) : null}
      <Section
        title={
          <span className="flex items-center gap-2">
            {online ? t('duty.online') : t('duty.offline')}
            <Badge variant={online ? 'success' : 'outline'}>{online ? '●' : '○'}</Badge>
          </span>
        }
        description={t('duty.keepOpen')}
      >
        {geo.permission !== 'granted' && !online ? (
          <p className="text-sm text-muted-foreground">{t('duty.permissionExplain')}</p>
        ) : null}
        {geo.permission === 'denied' ? (
          <Alert variant="destructive">{t('duty.permissionDenied')}</Alert>
        ) : null}
        {online && presence.data && !presence.data.dispatchable ? (
          <Alert>{t('duty.notDispatchable')}</Alert>
        ) : null}
        {toggle.isError ? <Alert variant="destructive">{t('common:status.error')}</Alert> : null}
        <Button
          size="xl"
          variant={online ? 'outline' : 'default'}
          className="w-full"
          disabled={toggle.isPending || geo.permission === 'unsupported'}
          onClick={() => toggle.mutate(!online)}
        >
          <Power className="size-6" />
          {toggle.isPending && !online
            ? t('duty.locating')
            : online
              ? t('duty.goOffline')
              : t('duty.goOnline')}
        </Button>
        {presence.data?.lastFixAt ? (
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="size-3" />
            {t('duty.lastUpdate', { time: formatDateTime(new Date(presence.data.lastFixAt), lng) })}
          </p>
        ) : null}
      </Section>
      {here ? (
        <Suspense fallback={<div className="h-72 animate-pulse rounded-lg border bg-muted" />}>
          <MapView
            className="h-72"
            center={here}
            zoom={13}
            markers={[{ id: 'me', tone: 'self', lat: here.lat, lng: here.lng }]}
            circle={
              profile.baseLocation
                ? { center: profile.baseLocation, radiusM: profile.serviceRadiusM }
                : undefined
            }
            tilesUrl={tilesUrl}
            assetsUrl={mapAssetsUrl}
            dark={dark}
            lang={lng}
            noBasemapLabel={t('duty.mapNoBasemap')}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
