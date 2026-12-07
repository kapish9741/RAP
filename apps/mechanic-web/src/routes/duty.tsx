import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Power } from 'lucide-react';
import { Suspense, lazy, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import type { LocationAck, MechanicProfile, PresenceState } from '@roadside/contracts';
import { formatDateTime } from '@roadside/i18n';
import { Alert, Badge, Button, Section, json, useTheme } from '@roadside/ui';

import { api } from '../lib/config.js';
import { useGeolocation } from '../lib/geolocation.js';
import { mapAssetsUrl, tilesUrl } from '../lib/map-config.js';

const MapView = lazy(() => import('@roadside/ui/map'));

/** Idle cadence (architecture §6.2). The server throttles independently. */
const SEND_EVERY_MS = 25_000;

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
    }, SEND_EVERY_MS);
    return () => clearInterval(timer);
  }, [online, queryClient]);

  const dark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const here = geo.fix ?? profile.baseLocation;
  const lng = i18n.language === 'hi' ? 'hi' : 'en';

  return (
    <div className="grid max-w-3xl gap-4">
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
