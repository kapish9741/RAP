import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import type { ComplaintView } from '@roadside/contracts';
import { formatDateTime } from '@roadside/i18n';
import { Badge, Button, Input, Section } from '@roadside/ui';

import { api } from '../lib/config.js';
import { RequireAdmin } from '../lib/require-admin.js';

function Complaint({ c }: { c: ComplaintView }) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [note, setNote] = useState(c.resolution ?? '');
  const update = useMutation({
    mutationFn: (status: 'IN_REVIEW' | 'RESOLVED' | 'REJECTED') =>
      api(`/v1/admin/complaints/${c.id}`, {
        method: 'POST',
        body: JSON.stringify({ status, resolution: note || null }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['complaints'] }),
  });
  const open = c.status === 'OPEN' || c.status === 'IN_REVIEW';
  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          <Badge variant={open ? 'warning' : 'outline'}>{c.status}</Badge> {c.category} ·{' '}
          {c.raisedBy}
        </span>
      }
      description={formatDateTime(new Date(c.createdAt), i18n.language === 'hi' ? 'hi' : 'en')}
    >
      <p className="text-sm">{c.description}</p>
      {c.bookingId ? (
        <Link className="text-sm underline underline-offset-4" to={`/bookings/${c.bookingId}`}>
          {c.bookingId.slice(0, 8)}
        </Link>
      ) : null}
      {open ? (
        <div className="grid gap-2">
          <Input
            aria-label={t('complaints.resolution')}
            placeholder={t('complaints.resolution')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            {c.status === 'OPEN' ? (
              <Button variant="outline" size="sm" onClick={() => update.mutate('IN_REVIEW')}>
                {t('complaints.review')}
              </Button>
            ) : null}
            <Button
              size="sm"
              disabled={note.trim().length < 3}
              onClick={() => update.mutate('RESOLVED')}
            >
              {t('complaints.resolve')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={note.trim().length < 3}
              onClick={() => update.mutate('REJECTED')}
            >
              {t('complaints.reject')}
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{c.resolution}</p>
      )}
    </Section>
  );
}

function Complaints() {
  const { t } = useTranslation('admin');
  const q = useQuery({
    queryKey: ['complaints'],
    queryFn: () => api<ComplaintView[]>('/v1/admin/complaints'),
  });
  return (
    <div className="grid max-w-3xl gap-4">
      <h1 className="text-xl font-semibold tracking-tight">{t('complaints.title')}</h1>
      {q.data?.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('complaints.empty')}</p>
      ) : null}
      {q.data?.map((c) => (
        <Complaint key={c.id} c={c} />
      ))}
    </div>
  );
}

export function ComplaintsPage() {
  return (
    <RequireAdmin>
      <Complaints />
    </RequireAdmin>
  );
}
