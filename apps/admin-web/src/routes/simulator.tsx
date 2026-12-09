import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { formatDateTime } from '@roadside/i18n';
import { Alert, Badge, Button, Field, Input, Section, json } from '@roadside/ui';

import { api } from '../lib/config.js';
import { RequireAdmin } from '../lib/require-admin.js';

interface Status {
  running: boolean;
  available?: boolean;
  stopsAt: string | null;
  requestsCreated: number;
  bots: Array<{ name: string; state: string; jobsCompleted: number }>;
}

function SimulatorPanel() {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ bots: 6, durationMinutes: 30, customersEverySeconds: 120 });
  const status = useQuery({
    queryKey: ['simulator'],
    queryFn: () => api<Status>('/v1/admin/simulator'),
    refetchInterval: 3_000,
  });
  const set = (s: Status) => queryClient.setQueryData(['simulator'], s);
  const start = useMutation({
    mutationFn: () => api<Status>('/v1/admin/simulator/start', json('POST', form)),
    onSuccess: set,
  });
  const stop = useMutation({
    mutationFn: () => api<Status>('/v1/admin/simulator/stop', json('POST')),
    onSuccess: set,
  });
  const s = status.data;
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const num = (key: keyof typeof form) => ({
    value: form[key],
    type: 'number',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [key]: Number(e.target.value) })),
  });

  return (
    <div className="grid max-w-2xl gap-4">
      <h1 className="text-xl font-semibold tracking-tight">{t('simulator.title')}</h1>
      {s && s.available === false ? <Alert>{t('simulator.unavailable')}</Alert> : null}
      <Section title={t('simulator.title')} description={t('simulator.note')}>
        {s?.running ? (
          <>
            <p className="text-sm">
              {t('simulator.running', {
                time: s.stopsAt ? formatDateTime(new Date(s.stopsAt), lng) : '',
              })}
            </p>
            <p className="text-sm text-muted-foreground">
              {t('simulator.requests', { n: s.requestsCreated })} ·{' '}
              {t('simulator.jobs', { n: s.bots.reduce((n, b) => n + b.jobsCompleted, 0) })}
            </p>
            <ul className="grid gap-1 text-sm">
              {s.bots.map((b) => (
                <li key={b.name} className="flex justify-between">
                  {b.name} <Badge variant="outline">{b.state}</Badge>
                </li>
              ))}
            </ul>
            <Button
              variant="destructive"
              className="justify-self-start"
              onClick={() => stop.mutate()}
              disabled={stop.isPending}
            >
              {t('simulator.stop')}
            </Button>
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field id="bots" label={t('simulator.bots')}>
                <Input id="bots" min={1} max={30} {...num('bots')} />
              </Field>
              <Field id="minutes" label={t('simulator.minutes')}>
                <Input id="minutes" min={1} max={120} {...num('durationMinutes')} />
              </Field>
              <Field id="customers" label={t('simulator.customers')}>
                <Input id="customers" min={0} max={3600} {...num('customersEverySeconds')} />
              </Field>
            </div>
            {start.isError ? <Alert variant="destructive">{t('common:status.error')}</Alert> : null}
            <Button
              className="justify-self-start"
              onClick={() => start.mutate()}
              disabled={start.isPending || s?.available === false}
            >
              {t('simulator.start')}
            </Button>
          </>
        )}
      </Section>
    </div>
  );
}

export function SimulatorPage() {
  return (
    <RequireAdmin>
      <SimulatorPanel />
    </RequireAdmin>
  );
}
