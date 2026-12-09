import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { formatDateTime } from '@roadside/i18n';
import { Alert, Badge, Button, DemoBadge, Field, Input, Section, Select } from '@roadside/ui';

import { adminPost } from '../lib/admin-api.js';
import { api } from '../lib/config.js';
import { RequireAdmin } from '../lib/require-admin.js';

interface Req {
  id: string;
  status: string;
  categoryCode: string;
  vehicleType: string;
  contactName: string;
  contactPhoneE164: string;
  landmark: string | null;
  createdAt: string;
  isSimulated: boolean;
}
interface Eligible {
  mechanicId: string;
  displayName: string;
  distanceM: number | null;
  online: boolean;
  isSimulated: boolean;
}

function Assign({ request }: { request: Req }) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [mechanicId, setMechanicId] = useState('');
  const [reason, setReason] = useState('');
  const eligible = useQuery({
    queryKey: ['eligible', request.id],
    queryFn: () => api<Eligible[]>(`/v1/admin/requests/${request.id}/eligible`),
  });
  const assign = useMutation({
    mutationFn: () => adminPost(`/v1/admin/requests/${request.id}/assign`, { mechanicId, reason }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['needs-help'] }),
  });
  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Field id={`m-${request.id}`} label={t('requests.pick')}>
        <Select
          id={`m-${request.id}`}
          value={mechanicId}
          onChange={(e) => setMechanicId(e.target.value)}
        >
          <option value="" />
          {eligible.data?.map((m) => (
            <option key={m.mechanicId} value={m.mechanicId}>
              {m.displayName} ·{' '}
              {m.distanceM === null ? '—' : `${(m.distanceM / 1000).toFixed(1)} km`} ·{' '}
              {m.online ? t('requests.online') : t('requests.offline')}
              {m.isSimulated ? ' · DEMO' : ''}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={`r-${request.id}`} label={t('requests.reason')}>
        <Input id={`r-${request.id}`} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Button
        disabled={!mechanicId || reason.trim().length < 3 || assign.isPending}
        onClick={() => assign.mutate()}
      >
        {t('requests.assign')}
      </Button>
      {assign.isError ? (
        <Alert variant="destructive" className="sm:col-span-3">
          {t('common:status.error')}
        </Alert>
      ) : null}
    </div>
  );
}

function Requests() {
  const { t, i18n } = useTranslation('admin');
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const q = useQuery({
    queryKey: ['needs-help'],
    queryFn: () => api<Req[]>('/v1/admin/requests'),
    refetchInterval: 10_000,
  });
  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold tracking-tight">{t('requests.title')}</h1>
      {q.data?.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('requests.empty')}</p>
      ) : null}
      {q.data?.map((r) => (
        <Section
          key={r.id}
          title={
            <span className="flex items-center gap-2">
              <Badge variant={r.status === 'NO_MECHANIC_FOUND' ? 'destructive' : 'outline'}>
                {r.status}
              </Badge>
              {r.categoryCode} · {r.vehicleType}
              {r.isSimulated ? <DemoBadge /> : null}
            </span>
          }
          description={`${r.contactName} · ${r.contactPhoneE164} · ${r.landmark ?? ''} · ${formatDateTime(new Date(r.createdAt), lng)}`}
        >
          <Assign request={r} />
        </Section>
      ))}
    </div>
  );
}

export function RequestsPage() {
  return (
    <RequireAdmin>
      <Requests />
    </RequireAdmin>
  );
}
