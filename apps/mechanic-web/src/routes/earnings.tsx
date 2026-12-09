import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { LedgerView } from '@roadside/contracts';
import { formatDateTime, formatInr } from '@roadside/i18n';
import { Section } from '@roadside/ui';

import { api } from '../lib/config.js';

export function EarningsView() {
  const { t, i18n } = useTranslation('mechanic');
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const ledger = useQuery({
    queryKey: ['ledger'],
    queryFn: () => api<LedgerView>('/v1/mechanic/ledger'),
  });
  const l = ledger.data;
  if (!l) return null;
  return (
    <div className="grid max-w-2xl gap-4">
      <Section title={t('money.earnings')} description={t('money.jobs', { n: l.earnings.jobs })}>
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="text-sm text-muted-foreground">{t('money.total')}</dt>
            <dd className="text-2xl font-semibold tabular-nums">
              {formatInr(l.earnings.totalPaise, lng)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">{t('money.last30')}</dt>
            <dd className="text-2xl font-semibold tabular-nums">
              {formatInr(l.earnings.last30DaysPaise, lng)}
            </dd>
          </div>
        </dl>
        <p className="text-sm">
          {l.balancePaise >= 0 ? t('money.owed') : t('money.credit')}:{' '}
          <span className="font-semibold tabular-nums">
            {formatInr(Math.abs(l.balancePaise), lng)}
          </span>
        </p>
      </Section>
      {l.entries.length > 0 ? (
        <Section title={t('money.ledger')}>
          <ul className="grid gap-1 text-sm">
            {l.entries.map((e) => (
              <li key={e.id} className="flex justify-between gap-4">
                <span>
                  {e.kind}{' '}
                  <span className="text-muted-foreground">
                    · {formatDateTime(new Date(e.createdAt), lng)}
                  </span>
                </span>
                <span className="tabular-nums">{formatInr(e.amountPaise, lng)}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}
