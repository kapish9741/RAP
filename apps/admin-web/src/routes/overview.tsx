import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { Overview } from '@roadside/contracts';
import { formatInr } from '@roadside/i18n';
import { Card, CardContent, CheckRow, Section } from '@roadside/ui';

import { api } from '../lib/config.js';
import { RequireAdmin } from '../lib/require-admin.js';

function Tile({ label, value }: { label: string; value: string | number }) {
  return (
    <Card className="gap-1 py-4">
      <CardContent className="grid gap-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-2xl font-semibold tabular-nums">{value}</span>
      </CardContent>
    </Card>
  );
}

function OverviewPanel() {
  const { t, i18n } = useTranslation('admin');
  const [demo, setDemo] = useState(false);
  const q = useQuery({
    queryKey: ['overview', demo],
    queryFn: () => api<Overview>(`/v1/admin/overview?simulated=${demo}`),
    refetchInterval: 15_000,
  });
  const o = q.data;
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);
  const max = Math.max(1, ...(o?.last7Days.map((d) => d.requests) ?? [1]));
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">{t('overview.title')}</h1>
        <CheckRow
          label={t('overview.demo')}
          checked={demo}
          onChange={(e) => setDemo(e.target.checked)}
        />
      </div>
      {o ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <Tile label={t('overview.online')} value={o.now.mechanicsOnline} />
            <Tile label={t('overview.searching')} value={o.now.searching} />
            <Tile label={t('overview.active')} value={o.now.activeBookings} />
            <Tile label={t('overview.verifications')} value={o.now.pendingVerifications} />
            <Tile label={t('overview.complaints')} value={o.now.openComplaints} />
            <Tile label={t('overview.disputes')} value={o.now.disputedPayments} />
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile
              label={t('overview.median')}
              value={o.kpis.medianAssignSeconds === null ? '—' : `${o.kpis.medianAssignSeconds}s`}
            />
            <Tile label={t('overview.noMechanicRate')} value={pct(o.kpis.noMechanicRate)} />
            <Tile label={t('overview.acceptance')} value={pct(o.kpis.offerAcceptanceRate)} />
            <Tile
              label={t('overview.revenue')}
              value={formatInr(o.kpis.settledRevenuePaise, lng)}
            />
          </div>
          <Section title={t('overview.week')}>
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-1 font-medium" />
                  <th className="py-1 font-medium">{t('overview.requests')}</th>
                  <th className="py-1 font-medium">{t('overview.completed')}</th>
                  <th className="py-1 font-medium">{t('overview.noMechanic')}</th>
                </tr>
              </thead>
              <tbody>
                {o.last7Days.map((d) => (
                  <tr key={d.day}>
                    <td className="py-1 pr-3 whitespace-nowrap text-muted-foreground">
                      {d.day.slice(5)}
                    </td>
                    <td className="py-1 pr-3">
                      <div className="flex items-center gap-2">
                        <div
                          className="h-2 rounded bg-foreground/80"
                          style={{ width: `${(d.requests / max) * 120}px` }}
                          aria-hidden
                        />
                        <span className="tabular-nums">{d.requests}</span>
                      </div>
                    </td>
                    <td className="py-1 pr-3 tabular-nums">{d.completed}</td>
                    <td className="py-1 tabular-nums">{d.noMechanic}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        </>
      ) : null}
    </div>
  );
}

export function OverviewPage() {
  return (
    <RequireAdmin>
      <OverviewPanel />
    </RequireAdmin>
  );
}
