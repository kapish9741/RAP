import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BookingMechanicView } from '@roadside/contracts';
import { formatInr } from '@roadside/i18n';
import { Alert, Badge, Button, Field, Input, Section, Select, json } from '@roadside/ui';

import { api } from '../lib/config.js';
import { idempotencyHeader } from '../lib/idempotency.js';

type Kind = 'PART' | 'LABOUR' | 'OTHER';
interface Line {
  kind: Kind;
  description: string;
  quantity: number;
  rupees: string;
}

const toPaise = (rupees: string) => Math.round(Number(rupees || '0') * 100);

/** Quote builder while working, and payment recording after completion. */
export function JobMoney({ booking }: { booking: BookingMechanicView }) {
  const { t, i18n } = useTranslation(['mechanic', 'customer', 'common']);
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const money = (p: number) => formatInr(p, lng);
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['active-booking'] });
  const post = (path: string, body: unknown = {}) =>
    api<unknown>(path, { ...json('POST', body), headers: idempotencyHeader() });

  const [lines, setLines] = useState<Line[]>([
    { kind: 'PART', description: '', quantity: 1, rupees: '' },
  ]);
  const [method, setMethod] = useState<'CASH' | 'UPI'>('CASH');
  const [received, setReceived] = useState(
    booking.payment ? String(booking.payment.amountPaise / 100) : '',
  );
  const [upiRef, setUpiRef] = useState('');
  const act = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) => post(path, body),
    onSuccess: refresh,
  });

  const openQuote = booking.quotes.find((q) => q.status === 'SUBMITTED');
  const valid = lines.every(
    (l) =>
      l.description.trim().length >= 2 &&
      l.quantity >= 1 &&
      toPaise(l.rupees) >= 0 &&
      l.rupees !== '',
  );
  const total = lines.reduce((s, l) => s + l.quantity * toPaise(l.rupees), 0);
  const update = (i: number, patch: Partial<Line>) =>
    setLines((all) => all.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <div className="grid gap-4">
      {booking.quotes.length > 0 ? (
        <ul className="grid gap-1 text-sm">
          {booking.quotes.map((q) => (
            <li key={q.id} className="flex items-center justify-between gap-2">
              <span>
                #{q.versionNo} · {money(q.totalPaise)}
              </span>
              <Badge variant="outline">{t(`money.statuses.${q.status}`)}</Badge>
            </li>
          ))}
        </ul>
      ) : null}

      {booking.status === 'IN_SERVICE' && openQuote ? (
        <Section title={t('money.quoteTitle')} description={t('money.waiting')}>
          <Button
            variant="outline"
            className="justify-self-start"
            onClick={() => act.mutate({ path: `/v1/quotes/${openQuote.id}/withdraw` })}
          >
            {t('money.withdraw')}
          </Button>
        </Section>
      ) : null}

      {booking.status === 'IN_SERVICE' && !openQuote ? (
        <Section title={t('money.quoteTitle')}>
          {lines.map((line, i) => (
            <div
              key={i}
              className="grid grid-cols-[1fr_auto] gap-2 rounded-md border p-2 sm:grid-cols-[7rem_1fr_4rem_7rem_auto]"
            >
              <Select
                aria-label={t('money.description')}
                value={line.kind}
                onChange={(e) => update(i, { kind: e.target.value as Kind })}
              >
                {(['PART', 'LABOUR', 'OTHER'] as const).map((k) => (
                  <option key={k} value={k}>
                    {t(`customer:money.quote.items.${k}`)}
                  </option>
                ))}
              </Select>
              <Input
                aria-label={t('money.description')}
                placeholder={t('money.description')}
                value={line.description}
                onChange={(e) => update(i, { description: e.target.value })}
              />
              <Input
                aria-label={t('money.qty')}
                type="number"
                min={1}
                value={line.quantity}
                onChange={(e) => update(i, { quantity: Math.max(1, Number(e.target.value)) })}
              />
              <Input
                aria-label={t('money.price')}
                inputMode="decimal"
                placeholder={t('money.price')}
                value={line.rupees}
                onChange={(e) => update(i, { rupees: e.target.value.replace(/[^\d.]/g, '') })}
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label="remove"
                disabled={lines.length === 1}
                onClick={() => setLines((all) => all.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            className="justify-self-start"
            onClick={() =>
              setLines((all) => [
                ...all,
                { kind: 'LABOUR', description: '', quantity: 1, rupees: '' },
              ])
            }
          >
            <Plus />
            {t('money.addItem')}
          </Button>
          <Button
            size="lg"
            disabled={!valid || act.isPending}
            onClick={() =>
              act.mutate({
                path: `/v1/bookings/${booking.id}/quotes`,
                body: {
                  items: lines.map((l) => ({
                    kind: l.kind,
                    description: l.description.trim(),
                    quantity: l.quantity,
                    unitPricePaise: toPaise(l.rupees),
                  })),
                },
              })
            }
          >
            {t('money.send', { amount: money(total) })}
          </Button>
        </Section>
      ) : null}

      {booking.payment ? (
        <Section
          title={t('money.recordTitle')}
          description={`${t('customer:money.payment.due')}: ${money(booking.payment.amountPaise)}`}
        >
          {booking.payment.status === 'PENDING' ? (
            <>
              <Field id="method" label={t('money.method')}>
                <Select
                  id="method"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as 'CASH' | 'UPI')}
                >
                  <option value="CASH">{t('money.cash')}</option>
                  <option value="UPI">{t('money.upi')}</option>
                </Select>
              </Field>
              <Field id="received" label={t('money.amount')}>
                <Input
                  id="received"
                  inputMode="decimal"
                  value={received}
                  onChange={(e) => setReceived(e.target.value.replace(/[^\d.]/g, ''))}
                />
              </Field>
              {method === 'UPI' ? (
                <Field id="upiRef" label={t('money.upiRef')}>
                  <Input id="upiRef" value={upiRef} onChange={(e) => setUpiRef(e.target.value)} />
                </Field>
              ) : null}
              <Button
                size="lg"
                disabled={received === '' || act.isPending}
                onClick={() =>
                  act.mutate({
                    path: `/v1/bookings/${booking.id}/payment/record`,
                    body: { method, amountPaise: toPaise(received), upiReference: upiRef || null },
                  })
                }
              >
                {t('money.record')}
              </Button>
            </>
          ) : null}
          {booking.payment.status === 'RECORDED_BY_MECHANIC' ? (
            <Alert>{t('money.recorded')}</Alert>
          ) : null}
          {booking.payment.status === 'SETTLED' ? (
            <Alert variant="success">{t('money.settled')}</Alert>
          ) : null}
          {booking.payment.status === 'DISPUTED' ? (
            <Alert variant="destructive">{t('money.disputed')}</Alert>
          ) : null}
        </Section>
      ) : null}
      {act.isError ? <Alert variant="destructive">{t('common:status.error')}</Alert> : null}
    </div>
  );
}
