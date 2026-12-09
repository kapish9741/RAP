import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';

import type {
  AdminMechanicDetail,
  AuditLogEntry,
  VerificationQueueItem,
} from '@roadside/contracts';
import { formatDateTime } from '@roadside/i18n';
import { Alert, Badge, Button, DemoBadge, Field, Section, Textarea, json } from '@roadside/ui';

import { api } from '../lib/config.js';
import { RequireAdmin } from '../lib/require-admin.js';
import { MechanicLedger } from './mechanic-ledger.js';

const statuses = ['SUBMITTED', 'APPROVED', 'REJECTED', 'SUSPENDED', 'DRAFT'] as const;

function locale(language: string) {
  return language === 'hi' ? 'hi' : 'en';
}

function Queue() {
  const { t, i18n } = useTranslation('admin');
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'SUBMITTED';
  const queue = useQuery({
    queryKey: ['verification-queue', status],
    queryFn: () => api<VerificationQueueItem[]>(`/v1/admin/mechanics?status=${status}`),
  });
  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold tracking-tight">{t('queue.title')}</h1>
      <div className="flex flex-wrap gap-2">
        {statuses.map((s) => (
          <Button
            key={s}
            size="sm"
            variant={s === status ? 'default' : 'outline'}
            onClick={() => setParams({ status: s })}
          >
            {t(`queue.filters.${s}`)}
          </Button>
        ))}
      </div>
      {queue.data?.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('queue.empty')}</p>
      ) : null}
      <ul className="divide-y rounded-lg border">
        {queue.data?.map((m) => (
          <li key={m.mechanicId}>
            <Link
              to={`/verification/${m.mechanicId}`}
              className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-accent"
            >
              <span className="grid gap-0.5">
                <span className="flex items-center gap-2 font-medium">
                  {m.displayName}
                  {m.isSimulated ? <DemoBadge label={t('queue.demo')} /> : null}
                </span>
                <span className="text-sm text-muted-foreground">
                  {m.email} · {m.phoneE164 ?? '—'}
                </span>
              </span>
              <span className="text-right text-sm text-muted-foreground">
                {m.submittedAt
                  ? formatDateTime(new Date(m.submittedAt), locale(i18n.language))
                  : '—'}
                <br />
                {t('queue.documents', { count: m.documentCount })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DocumentLink({
  mechanicId,
  documentId,
  label,
}: {
  mechanicId: string;
  documentId: string;
  label: string;
}) {
  const { t } = useTranslation('admin');
  const open = useMutation({
    mutationFn: () =>
      api<{ url: string }>(
        `/v1/admin/mechanics/${mechanicId}/documents/${documentId}/url`,
        json('POST'),
      ),
    // Open in a new tab; the URL expires in 5 minutes and the view is audited server-side.
    onSuccess: ({ url }) => window.open(url, '_blank', 'noopener,noreferrer'),
  });
  return (
    <Button variant="outline" size="sm" onClick={() => open.mutate()} disabled={open.isPending}>
      <ExternalLink />
      {t('detail.view')} {label}
    </Button>
  );
}

function Detail() {
  const { t, i18n } = useTranslation(['admin', 'mechanic']);
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const detail = useQuery({
    queryKey: ['mechanic-detail', id],
    queryFn: () => api<AdminMechanicDetail>(`/v1/admin/mechanics/${id}`),
  });
  const history = useQuery({
    queryKey: ['audit', id],
    queryFn: () => api<{ items: AuditLogEntry[] }>(`/v1/admin/audit-logs?entityId=${id}`),
  });
  const decide = useMutation({
    mutationFn: (action: 'approve' | 'reject' | 'suspend' | 'reinstate') =>
      api<AdminMechanicDetail>(
        `/v1/admin/mechanics/${id}/${action}`,
        json('POST', action === 'reject' || action === 'suspend' ? { reason } : undefined),
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(['mechanic-detail', id], data);
      void queryClient.invalidateQueries({ queryKey: ['audit', id] });
      void queryClient.invalidateQueries({ queryKey: ['verification-queue'] });
      setReason('');
    },
  });

  if (detail.isPending)
    return <p className="text-muted-foreground">{t('common:status.loading')}</p>;
  if (!detail.data) return <Alert variant="destructive">{t('common:status.error')}</Alert>;
  const m = detail.data;
  const lng = locale(i18n.language);

  return (
    <div className="grid max-w-4xl gap-4">
      <div className="flex items-center gap-3">
        {m.photoUrl ? (
          <img src={m.photoUrl} alt="" className="size-14 rounded-full border object-cover" />
        ) : null}
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            {m.displayName}
            <Badge variant="outline">{m.verificationStatus}</Badge>
            {m.isSimulated ? <DemoBadge /> : null}
          </h1>
          <p className="text-sm text-muted-foreground">
            {m.email} · {m.phoneE164 ?? '—'} · {m.aadhaarMasked ?? '—'}
          </p>
        </div>
      </div>
      {m.isFlagged ? <Alert variant="destructive">{t('detail.flagged')}</Alert> : null}
      {m.rejectionReason ? <Alert>{m.rejectionReason}</Alert> : null}

      <Section title={t('detail.capabilities')}>
        <p className="text-sm">
          {m.vehicleTypes.join(', ')} · {m.skills.join(', ')}
        </p>
        <p className="text-sm text-muted-foreground">{m.equipment.join(', ') || '—'}</p>
        <p className="text-sm text-muted-foreground">
          {m.baseLocation ? `${m.baseLocation.lat}, ${m.baseLocation.lng}` : '—'} ·{' '}
          {m.serviceRadiusM / 1000} km
        </p>
      </Section>

      <Section
        title={t('detail.documents')}
        description={t('detail.signedUrlNote', { minutes: 5 })}
      >
        <div className="flex flex-wrap gap-2">
          {m.documents.map((d) => (
            <DocumentLink
              key={d.id}
              mechanicId={m.id}
              documentId={d.id}
              label={t(`mechanic:docKinds.${d.kind}`)}
            />
          ))}
        </div>
      </Section>

      {m.verificationStatus === 'APPROVED' || m.verificationStatus === 'SUSPENDED' ? (
        <MechanicLedger mechanicId={m.id} />
      ) : null}

      <Section title={t('detail.history')}>
        <ul className="grid gap-1 text-sm">
          {history.data?.items.map((e) => (
            <li key={e.id} className="flex justify-between gap-4">
              <span>
                {e.action} <span className="text-muted-foreground">({e.actorRole})</span>
              </span>
              <span className="text-muted-foreground">
                {formatDateTime(new Date(e.createdAt), lng)}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t('detail.reason')}>
        <Field id="reason" label={t('detail.reason')}>
          <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {decide.isError ? <Alert variant="destructive">{t('common:status.error')}</Alert> : null}
        <div className="flex flex-wrap gap-2">
          {m.verificationStatus === 'SUBMITTED' ? (
            <>
              <Button onClick={() => decide.mutate('approve')} disabled={decide.isPending}>
                {t('detail.approve')}
              </Button>
              <Button
                variant="destructive"
                onClick={() => decide.mutate('reject')}
                disabled={decide.isPending || reason.trim().length < 3}
              >
                {t('detail.reject')}
              </Button>
            </>
          ) : null}
          {m.verificationStatus === 'APPROVED' ? (
            <Button
              variant="destructive"
              onClick={() => decide.mutate('suspend')}
              disabled={decide.isPending || reason.trim().length < 3}
            >
              {t('detail.suspend')}
            </Button>
          ) : null}
          {m.verificationStatus === 'SUSPENDED' ? (
            <Button onClick={() => decide.mutate('reinstate')} disabled={decide.isPending}>
              {t('detail.reinstate')}
            </Button>
          ) : null}
        </div>
      </Section>
    </div>
  );
}

export function QueuePage() {
  return (
    <RequireAdmin>
      <Queue />
    </RequireAdmin>
  );
}

export function DetailPage() {
  return (
    <RequireAdmin>
      <Detail />
    </RequireAdmin>
  );
}
