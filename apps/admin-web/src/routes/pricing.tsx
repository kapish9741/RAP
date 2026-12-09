import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { PricingRuleView } from '@roadside/contracts';
import { Alert, Button, Input, Section } from '@roadside/ui';

import { adminPost } from '../lib/admin-api.js';
import { api } from '../lib/config.js';
import { RequireAdmin } from '../lib/require-admin.js';

/** Edit in rupees / percent, store in paise / basis points (ADR-0018). */
const fields = [
  ['baseFeePaise', 'base', 100],
  ['visitFeePaise', 'visit', 100],
  ['perKmPaise', 'perKm', 100],
  ['includedKm', 'includedKm', 1],
  ['nightSurchargeBps', 'night', 100],
  ['cancellationFeePaise', 'cancel', 100],
  ['cancellationGraceS', 'grace', 1],
  ['commissionBps', 'commission', 100],
] as const;

function RuleRow({ rule }: { rule: PricingRuleView }) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [values, setValues] = useState(() =>
    Object.fromEntries(fields.map(([k, , scale]) => [k, String(rule[k] / scale)])),
  );
  const save = useMutation({
    mutationFn: () =>
      adminPost(
        `/v1/admin/pricing/${rule.id}`,
        Object.fromEntries(
          fields.map(([k, , scale]) => [k, Math.round(Number(values[k]) * scale)]),
        ),
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['pricing'] }),
  });
  return (
    <Section title={`${rule.categoryNameEn} · ${rule.vehicleType}`}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {fields.map(([k, label]) => (
          <label key={k} className="grid gap-1 text-xs text-muted-foreground">
            {t(`pricing.${label}`)}
            <Input
              inputMode="decimal"
              value={values[k]}
              onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))}
            />
          </label>
        ))}
      </div>
      {save.isError ? <Alert variant="destructive">{t('common:status.error')}</Alert> : null}
      <Button
        size="sm"
        className="justify-self-start"
        disabled={save.isPending}
        onClick={() => save.mutate()}
      >
        {t('pricing.save')}
      </Button>
    </Section>
  );
}

function Pricing() {
  const { t } = useTranslation('admin');
  const q = useQuery({
    queryKey: ['pricing'],
    queryFn: () => api<PricingRuleView[]>('/v1/admin/pricing'),
  });
  return (
    <div className="grid max-w-4xl gap-4">
      <h1 className="text-xl font-semibold tracking-tight">{t('pricing.title')}</h1>
      <p className="text-sm text-muted-foreground">{t('pricing.note')}</p>
      {q.data?.map((r) => (
        <RuleRow key={r.id} rule={r} />
      ))}
    </div>
  );
}

export function PricingPage() {
  return (
    <RequireAdmin>
      <Pricing />
    </RequireAdmin>
  );
}
