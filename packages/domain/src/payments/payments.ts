import { defineMachine } from '../machine/machine.js';
import { bps } from '../pricing/estimate.js';

export type PaymentStatus =
  | 'PENDING'
  | 'RECORDED_BY_MECHANIC'
  | 'CONFIRMED_BY_CUSTOMER'
  | 'SETTLED'
  | 'DISPUTED'
  | 'PROCESSING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'REFUNDED';
export type PaymentEvent = 'RECORD' | 'CONFIRM' | 'DISPUTE' | 'SETTLE' | 'RESOLVE' | 'RESET';

/**
 * Pilot payments: cash/UPI paid to the mechanic, recorded by them, confirmed by the customer
 * (architecture §4.5). Nothing becomes paid from a frontend signal alone.
 */
export const paymentMachine = defineMachine<
  PaymentStatus,
  PaymentEvent,
  'CUSTOMER' | 'GUEST' | 'MECHANIC' | 'ADMIN' | 'SYSTEM'
>('payment', [
  { event: 'RECORD', from: ['PENDING'], to: 'RECORDED_BY_MECHANIC', actors: ['MECHANIC'] },
  {
    event: 'CONFIRM',
    from: ['RECORDED_BY_MECHANIC'],
    to: 'CONFIRMED_BY_CUSTOMER',
    actors: ['CUSTOMER', 'GUEST', 'SYSTEM'],
  },
  {
    event: 'DISPUTE',
    from: ['PENDING', 'RECORDED_BY_MECHANIC'],
    to: 'DISPUTED',
    actors: ['CUSTOMER', 'GUEST', 'MECHANIC', 'SYSTEM'],
  },
  { event: 'SETTLE', from: ['CONFIRMED_BY_CUSTOMER'], to: 'SETTLED', actors: ['SYSTEM'] },
  { event: 'RESOLVE', from: ['DISPUTED'], to: 'SETTLED', actors: ['ADMIN'] },
  { event: 'RESET', from: ['DISPUTED'], to: 'PENDING', actors: ['ADMIN'] },
]);

export const AUTO_CONFIRM_AFTER_S = 24 * 3600;

export type BillLineCode = 'BASE' | 'NIGHT_SURCHARGE' | 'TOWING_DISTANCE' | 'VISIT_FEE' | 'QUOTE';

export interface BillLine {
  code: BillLineCode;
  description?: string;
  amountPaise: number;
  quantity?: number;
}

/**
 * The final amount at completion. Normally the confirmed estimate's lines plus approved quotes;
 * after a rejected quote with "pay visit fee and end", only the visit fee, plus any quote
 * approved earlier (that work was done).
 */
export function finalBill(input: {
  estimateLines: ReadonlyArray<{
    code: string;
    amountPaise: number;
    quantity?: number | undefined;
  }>;
  visitFeePaise: number;
  visitFeeOnly: boolean;
  approvedQuotes: ReadonlyArray<{ id: string; totalPaise: number; note?: string | null }>;
}): { lines: BillLine[]; totalPaise: number } {
  const lines: BillLine[] = input.visitFeeOnly
    ? [{ code: 'VISIT_FEE', amountPaise: input.visitFeePaise }]
    : input.estimateLines.map((l) => ({
        code: l.code as BillLineCode,
        amountPaise: l.amountPaise,
        ...(l.quantity !== undefined ? { quantity: l.quantity } : {}),
      }));
  for (const q of input.approvedQuotes) {
    lines.push({
      code: 'QUOTE',
      amountPaise: q.totalPaise,
      ...(q.note ? { description: q.note } : {}),
    });
  }
  return { lines, totalPaise: lines.reduce((s, l) => s + l.amountPaise, 0) };
}

/** The platform's commission on a settled payment (0% in the pilot by default). */
export function commissionOn(amountPaise: number, commissionBps: number): number {
  return bps(amountPaise, commissionBps);
}
