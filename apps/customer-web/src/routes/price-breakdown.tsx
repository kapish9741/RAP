import { useTranslation } from 'react-i18next';

import type { PriceEstimate } from '@roadside/contracts';
import { formatInr } from '@roadside/i18n';

/** The breakdown the customer must see before confirming; impossible to misread (product §11). */
export function PriceBreakdown({ estimate }: { estimate: PriceEstimate }) {
  const { t, i18n } = useTranslation('customer');
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const money = (p: number) => formatInr(p, lng);
  const label = (code: string, quantity?: number) =>
    code === 'BASE'
      ? t('request.review.base')
      : code === 'NIGHT_SURCHARGE'
        ? t('request.review.night')
        : t('request.review.towing', { km: quantity });
  return (
    <div className="grid gap-3">
      <dl className="grid gap-2 text-sm">
        {estimate.lines.map((line) => (
          <div key={line.code} className="flex justify-between gap-4">
            <dt>{label(line.code, line.quantity)}</dt>
            <dd className="tabular-nums">{money(line.amountPaise)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 border-t pt-2 text-base font-semibold">
          <dt>
            {t('request.review.total')}
            {estimate.distanceSource === 'APPROX' ? (
              <span className="ml-1 text-xs font-normal text-muted-foreground">
                ({t('request.review.approx')})
              </span>
            ) : null}
          </dt>
          <dd className="tabular-nums">{money(estimate.totalPaise)}</dd>
        </div>
      </dl>
      <ul className="grid gap-1 text-xs text-muted-foreground">
        <li>{t('request.review.visitFee', { amount: money(estimate.visitFeePaise) })}</li>
        {estimate.cancellationFeePaise > 0 ? (
          <li>
            {t('request.review.cancelFee', {
              minutes: Math.round(estimate.cancellationGraceS / 60),
              amount: money(estimate.cancellationFeePaise),
            })}
          </li>
        ) : null}
        <li>{t('request.review.payNote')}</li>
      </ul>
    </div>
  );
}
