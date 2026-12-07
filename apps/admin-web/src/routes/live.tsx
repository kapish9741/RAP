import { useQuery } from '@tanstack/react-query';
import { Suspense, lazy } from 'react';
import { useTranslation } from 'react-i18next';

import type { LiveMechanic } from '@roadside/contracts';
import { formatDateTime } from '@roadside/i18n';
import { Badge, DemoBadge, useTheme } from '@roadside/ui';

import { api } from '../lib/config.js';
import { mapAssetsUrl, tilesUrl } from '../lib/map-config.js';
import { RequireAdmin } from '../lib/require-admin.js';

const MapView = lazy(() => import('@roadside/ui/map'));
const SONIPAT = { lat: 28.9931, lng: 77.0151 };

function Live() {
  const { t, i18n } = useTranslation('admin');
  const { theme } = useTheme();
  // Polling until the admin socket room is wired up (Phase 5/8).
  const live = useQuery({
    queryKey: ['live-mechanics'],
    queryFn: () => api<LiveMechanic[]>('/v1/admin/live/mechanics'),
    refetchInterval: 10_000,
  });
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const dark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const mechanics = live.data ?? [];

  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold tracking-tight">{t('live.title')}</h1>
      <Suspense fallback={<div className="h-[28rem] animate-pulse rounded-lg border bg-muted" />}>
        <MapView
          className="h-[28rem]"
          center={SONIPAT}
          zoom={12}
          fitToMarkers
          markers={mechanics.map((m) => ({
            id: m.mechanicId,
            lat: m.lat,
            lng: m.lng,
            tone: m.isFlagged ? 'flagged' : m.isSimulated ? 'demo' : 'mechanic',
            label: m.displayName,
          }))}
          tilesUrl={tilesUrl}
          assetsUrl={mapAssetsUrl}
          dark={dark}
          lang={lng}
        />
      </Suspense>
      {mechanics.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('live.empty')}</p>
      ) : null}
      <ul className="divide-y rounded-lg border">
        {mechanics.map((m) => (
          <li
            key={m.mechanicId}
            className="flex items-center justify-between gap-4 px-4 py-2 text-sm"
          >
            <span className="flex items-center gap-2 font-medium">
              {m.displayName}
              {m.isSimulated ? <DemoBadge /> : null}
              {m.isFlagged ? <Badge variant="warning">{t('live.flagged')}</Badge> : null}
            </span>
            <span className="text-muted-foreground">
              ±{Math.round(m.accuracyM)} m ·{' '}
              {t('live.updated', { time: formatDateTime(new Date(m.lastFixAt), lng) })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LivePage() {
  return (
    <RequireAdmin>
      <Live />
    </RequireAdmin>
  );
}
