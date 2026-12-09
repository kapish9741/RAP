import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';

import { formatDateTime } from '@roadside/i18n';
import { Alert, Badge, Button, CheckRow, DemoBadge, Field, Section, Textarea } from '@roadside/ui';

import { adminPost } from '../lib/admin-api.js';
import { api } from '../lib/config.js';
import { RequireAdmin } from '../lib/require-admin.js';

interface Row {
  id: string;
  status: string;
  kind: string;
  categoryCode: string;
  customerName: string;
  mechanicName: string;
  createdAt: string;
  isSimulated: boolean;
}
interface Event {
  scope: string;
  status: string;
  actorType: string;
  reason: string | null;
  at: string;
}
const TERMINAL = [
  'CLOSED',
  'CANCELLED_BY_CUSTOMER',
  'CANCELLED_BY_MECHANIC',
  'CANCELLED_BY_ADMIN',
  'CUSTOMER_UNREACHABLE',
];

function List() {
  const { t, i18n } = useTranslation('admin');
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const q = useInfiniteQuery({
    queryKey: ['admin-bookings'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<Row[]>(`/v1/admin/bookings?limit=50${pageParam ? `&before=${pageParam}` : ''}`),
    getNextPageParam: (last) => (last.length === 50 ? (last.at(-1)?.id ?? null) : null),
  });
  const rows = q.data?.pages.flat() ?? [];
  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold tracking-tight">{t('bookings.title')}</h1>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('bookings.empty')}</p>
      ) : null}
      <ul className="divide-y rounded-lg border">
        {rows.map((b) => (
          <li key={b.id}>
            <Link
              to={`/bookings/${b.id}`}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-accent"
            >
              <span className="flex items-center gap-2">
                <Badge variant="outline">{b.status}</Badge>
                <span className="font-medium">{b.categoryCode}</span>
                <span className="text-sm text-muted-foreground">
                  {b.customerName} → {b.mechanicName}
                </span>
                {b.isSimulated ? <DemoBadge /> : null}
              </span>
              <span className="text-sm text-muted-foreground">
                {formatDateTime(new Date(b.createdAt), lng)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {q.hasNextPage ? (
        <Button
          variant="outline"
          className="justify-self-start"
          onClick={() => void q.fetchNextPage()}
        >
          {t('bookings.more')}
        </Button>
      ) : null}
    </div>
  );
}

function Detail() {
  const { t, i18n } = useTranslation('admin');
  const { id = '' } = useParams();
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [redispatch, setRedispatch] = useState(true);
  const timeline = useQuery({
    queryKey: ['timeline', id],
    queryFn: () => api<Event[]>(`/v1/admin/bookings/${id}/timeline`),
  });
  const latest = timeline.data?.filter((e) => e.scope === 'BOOKING').at(-1)?.status;
  const cancel = useMutation({
    mutationFn: () => adminPost(`/v1/admin/bookings/${id}/cancel`, { reason, redispatch }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['timeline', id] }),
  });
  return (
    <div className="grid max-w-3xl gap-4">
      <Section title={t('bookings.timeline')}>
        <ol className="grid gap-2 text-sm">
          {timeline.data?.map((e, i) => (
            <li key={i} className="grid grid-cols-[6rem_1fr_auto] gap-3">
              <Badge variant="outline">{e.scope}</Badge>
              <span>
                {e.status}{' '}
                <span className="text-muted-foreground">
                  ({e.actorType}
                  {e.reason ? ` · ${e.reason}` : ''})
                </span>
              </span>
              <span className="text-muted-foreground">{formatDateTime(new Date(e.at), lng)}</span>
            </li>
          ))}
        </ol>
      </Section>
      {latest && !TERMINAL.includes(latest) ? (
        <Section title={t('bookings.cancel')}>
          <Field id="reason" label={t('bookings.reason')}>
            <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <CheckRow
            label={t('bookings.redispatch')}
            checked={redispatch}
            onChange={(e) => setRedispatch(e.target.checked)}
          />
          {cancel.isError ? <Alert variant="destructive">{t('common:status.error')}</Alert> : null}
          <Button
            variant="destructive"
            className="justify-self-start"
            disabled={reason.trim().length < 3 || cancel.isPending}
            onClick={() => cancel.mutate()}
          >
            {t('bookings.cancel')}
          </Button>
        </Section>
      ) : null}
    </div>
  );
}

export function BookingsPage() {
  return (
    <RequireAdmin>
      <List />
    </RequireAdmin>
  );
}

export function BookingDetailPage() {
  return (
    <RequireAdmin>
      <Detail />
    </RequireAdmin>
  );
}
