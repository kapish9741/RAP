import { useMutation } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import {
  complaintCategories,
  type BookingCustomerView,
  type PriceEstimate,
} from '@roadside/contracts';
import { formatDateTime, formatInr } from '@roadside/i18n';
import { Alert, Button, Field, Section, Select, Textarea, cn, json } from '@roadside/ui';

import { api } from '../lib/config.js';
import { guestHeaders, newIdempotencyKey } from '../lib/session.js';

/** Quote decision, payment confirmation, review and complaint for one booking. */
export function BookingMoney({
  booking,
  requestId,
  estimate,
  onChange,
}: {
  booking: BookingCustomerView;
  requestId: string;
  estimate: PriceEstimate;
  onChange: () => void;
}) {
  const { t, i18n } = useTranslation('customer');
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const money = (p: number) => formatInr(p, lng);
  const post = (path: string, body?: unknown) =>
    api<unknown>(path, {
      ...json('POST', body ?? {}),
      headers: { ...guestHeaders(requestId), 'idempotency-key': newIdempotencyKey() },
    });
  const act = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) => post(path, body),
    onSuccess: onChange,
  });

  const [declining, setDeclining] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [complaintOpen, setComplaintOpen] = useState(false);
  const [category, setCategory] = useState<(typeof complaintCategories)[number]>('OTHER');
  const [description, setDescription] = useState('');
  const [complaintSent, setComplaintSent] = useState(false);

  const openQuote = booking.quotes.find((q) => q.status === 'SUBMITTED');
  const towingChosen = booking.quotes.some((q) => q.rejectionOutcome === 'CONVERT_TO_TOWING');
  const p = booking.payment;
  const done = booking.status === 'COMPLETED' || booking.status === 'CLOSED';

  return (
    <div className="grid gap-4">
      {openQuote ? (
        <Section
          title={t('money.quote.title')}
          description={t('money.quote.expires', {
            time: formatDateTime(new Date(openQuote.expiresAt), lng),
          })}
        >
          <ul className="grid gap-1 text-sm">
            {openQuote.items.map((item, i) => (
              <li key={i} className="flex justify-between gap-4">
                <span>
                  {item.description}{' '}
                  <span className="text-muted-foreground">
                    · {t(`money.quote.items.${item.kind}`)} × {item.quantity}
                  </span>
                </span>
                <span className="tabular-nums">{money(item.lineTotalPaise)}</span>
              </li>
            ))}
          </ul>
          {openQuote.note ? (
            <p className="text-sm text-muted-foreground">{openQuote.note}</p>
          ) : null}
          {!declining ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                size="lg"
                disabled={act.isPending}
                onClick={() =>
                  act.mutate({
                    path: `/v1/quotes/${openQuote.id}/respond`,
                    body: { decision: 'APPROVE' },
                  })
                }
              >
                {t('money.quote.approve', { amount: money(openQuote.totalPaise) })}
              </Button>
              <Button size="lg" variant="outline" onClick={() => setDeclining(true)}>
                {t('money.quote.reject')}
              </Button>
            </div>
          ) : (
            <div className="grid gap-2">
              <p className="text-sm font-medium">{t('money.quote.rejectTitle')}</p>
              <Button
                variant="outline"
                disabled={act.isPending}
                onClick={() =>
                  act.mutate({
                    path: `/v1/quotes/${openQuote.id}/respond`,
                    body: { decision: 'REJECT', outcome: 'VISIT_FEE_ONLY' },
                  })
                }
              >
                {t('money.quote.visitFee', { amount: money(estimate.visitFeePaise) })}
              </Button>
              <Button
                variant="outline"
                disabled={act.isPending}
                onClick={() =>
                  act.mutate({
                    path: `/v1/quotes/${openQuote.id}/respond`,
                    body: { decision: 'REJECT', outcome: 'CONVERT_TO_TOWING' },
                  })
                }
              >
                {t('money.quote.towing', { amount: money(estimate.visitFeePaise) })}
              </Button>
            </div>
          )}
        </Section>
      ) : null}

      {towingChosen && done ? (
        <Button asChild size="lg">
          <Link to="/help">{t('money.quote.towingNext')}</Link>
        </Button>
      ) : null}

      {p ? (
        <Section title={t('money.payment.title')}>
          <dl className="grid gap-1 text-sm">
            {p.lines.map((l, i) => (
              <div key={i} className="flex justify-between gap-4">
                <dt>{t(`money.payment.lines.${l.code}`)}</dt>
                <dd className="tabular-nums">{money(l.amountPaise)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 border-t pt-1 font-semibold">
              <dt>{t('money.payment.due')}</dt>
              <dd className="tabular-nums">{money(p.amountPaise)}</dd>
            </div>
          </dl>
          {p.status === 'PENDING' ? (
            <p className="text-sm text-muted-foreground">{t('money.payment.pending')}</p>
          ) : null}
          {p.status === 'RECORDED_BY_MECHANIC' ? (
            <>
              <Alert>
                {t('money.payment.recorded', {
                  amount: money(p.recordedAmountPaise ?? p.amountPaise),
                  method: p.method ?? '',
                })}
              </Alert>
              <Button
                size="lg"
                disabled={act.isPending}
                onClick={() => act.mutate({ path: `/v1/bookings/${booking.id}/payment/confirm` })}
              >
                {t('money.payment.confirm')}
              </Button>
              <Field id="dispute" label={t('money.payment.disputeReason')}>
                <Textarea
                  id="dispute"
                  value={disputeReason}
                  onChange={(e) => setDisputeReason(e.target.value)}
                />
              </Field>
              <Button
                variant="outline"
                disabled={disputeReason.trim().length < 5 || act.isPending}
                onClick={() =>
                  act.mutate({
                    path: `/v1/bookings/${booking.id}/payment/dispute`,
                    body: { reason: disputeReason },
                  })
                }
              >
                {t('money.payment.dispute')}
              </Button>
            </>
          ) : null}
          {p.status === 'SETTLED' ? (
            <Alert variant="success">
              {t('money.payment.settled')}
              {p.autoConfirmed ? ` ${t('money.payment.auto')}` : ''}
            </Alert>
          ) : null}
          {p.status === 'DISPUTED' ? <Alert>{t('money.payment.disputed')}</Alert> : null}
        </Section>
      ) : null}

      {done && !booking.review ? (
        <Section title={t('money.review.title')}>
          <div className="flex gap-1" role="radiogroup" aria-label={t('money.review.title')}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n}`}
                onClick={() => setRating(n)}
                className="p-1"
              >
                <Star
                  className={cn(
                    'size-8',
                    n <= rating ? 'fill-foreground text-foreground' : 'text-muted-foreground',
                  )}
                />
              </button>
            ))}
          </div>
          <Field id="comment" label={t('money.review.comment')}>
            <Textarea
              id="comment"
              value={comment}
              maxLength={500}
              onChange={(e) => setComment(e.target.value)}
            />
          </Field>
          <Button
            className="justify-self-start"
            disabled={rating === 0 || act.isPending}
            onClick={() =>
              act.mutate({
                path: `/v1/bookings/${booking.id}/review`,
                body: { rating, comment: comment || null },
              })
            }
          >
            {t('money.review.submit')}
          </Button>
        </Section>
      ) : null}
      {booking.review ? (
        <p className="text-sm text-muted-foreground">{t('money.review.thanks')}</p>
      ) : null}

      {complaintSent ? (
        <Alert variant="success">{t('money.complaint.sent')}</Alert>
      ) : complaintOpen ? (
        <Section title={t('money.complaint.title')}>
          <Field id="category" label={t('money.complaint.category')}>
            <Select
              id="category"
              value={category}
              onChange={(e) => setCategory(e.target.value as typeof category)}
            >
              {complaintCategories.map((c) => (
                <option key={c} value={c}>
                  {t(`money.complaint.categories.${c}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="description" label={t('money.complaint.description')}>
            <Textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <Button
            className="justify-self-start"
            disabled={description.trim().length < 10}
            onClick={() =>
              void post(`/v1/bookings/${booking.id}/complaints`, { category, description }).then(
                () => setComplaintSent(true),
              )
            }
          >
            {t('money.complaint.submit')}
          </Button>
        </Section>
      ) : (
        <Button
          variant="link"
          className="justify-self-start px-0"
          onClick={() => setComplaintOpen(true)}
        >
          {t('money.complaint.link')}
        </Button>
      )}
      {act.isError ? <Alert variant="destructive">{t('common:status.error')}</Alert> : null}
    </div>
  );
}
