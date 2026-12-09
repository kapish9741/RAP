import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { LedgerView } from '@roadside/contracts';
import { formatInr } from '@roadside/i18n';
import { Button, Input, Section } from '@roadside/ui';

import { adminPost } from '../lib/admin-api.js';
import { api } from '../lib/config.js';

/** Balance and settlement entry for one mechanic (shown on the verification detail page). */
export function MechanicLedger({ mechanicId }: { mechanicId: string }) {
  const { t, i18n } = useTranslation('admin');
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const queryClient = useQueryClient();
  const [rupees, setRupees] = useState('');
  const [memo, setMemo] = useState('');
  const ledger = useQuery({
    queryKey: ['ledger', mechanicId],
    queryFn: () => api<LedgerView>(`/v1/admin/mechanics/${mechanicId}/ledger`),
  });
  const settle = useMutation({
    // Money received from the mechanic reduces what they owe, so it's recorded as a negative entry.
    mutationFn: () =>
      adminPost(`/v1/admin/mechanics/${mechanicId}/ledger`, {
        kind: 'SETTLEMENT',
        amountPaise: -Math.round(Number(rupees) * 100),
        memo,
      }),
    onSuccess: () => {
      setRupees('');
      setMemo('');
      void queryClient.invalidateQueries({ queryKey: ['ledger', mechanicId] });
    },
  });
  if (!ledger.data) return null;
  return (
    <Section
      title={t('ledger.title')}
      description={`${t('ledger.balance')}: ${formatInr(ledger.data.balancePaise, lng)}`}
    >
      <div className="grid gap-2 sm:grid-cols-[8rem_1fr_auto]">
        <Input
          aria-label={t('ledger.amount')}
          placeholder={t('ledger.amount')}
          inputMode="decimal"
          value={rupees}
          onChange={(e) => setRupees(e.target.value.replace(/[^\d.]/g, ''))}
        />
        <Input
          aria-label={t('ledger.memo')}
          placeholder={t('ledger.memo')}
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
        />
        <Button
          disabled={!rupees || Number(rupees) <= 0 || memo.trim().length < 3 || settle.isPending}
          onClick={() => settle.mutate()}
        >
          {t('ledger.settle')}
        </Button>
      </div>
    </Section>
  );
}
