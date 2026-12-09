import { defineMachine } from '../machine/machine.js';

export type QuoteStatus = 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'WITHDRAWN';
export type QuoteEvent = 'APPROVE' | 'REJECT' | 'EXPIRE' | 'WITHDRAW';

/** Extra work found on site (architecture §4.4). */
export const quoteMachine = defineMachine<
  QuoteStatus,
  QuoteEvent,
  'CUSTOMER' | 'GUEST' | 'MECHANIC' | 'SYSTEM'
>('quotation', [
  { event: 'APPROVE', from: ['SUBMITTED'], to: 'APPROVED', actors: ['CUSTOMER', 'GUEST'] },
  { event: 'REJECT', from: ['SUBMITTED'], to: 'REJECTED', actors: ['CUSTOMER', 'GUEST'] },
  { event: 'EXPIRE', from: ['SUBMITTED'], to: 'EXPIRED', actors: ['SYSTEM'] },
  { event: 'WITHDRAW', from: ['SUBMITTED'], to: 'WITHDRAWN', actors: ['MECHANIC'] },
]);

export const QUOTE_TTL_S = 15 * 60;
export const MAX_QUOTE_ITEMS = 20;

export interface QuoteItemInput {
  kind: 'PART' | 'LABOUR' | 'OTHER';
  description: string;
  quantity: number;
  unitPricePaise: number;
}

export function quoteTotals(items: readonly QuoteItemInput[]) {
  if (items.length === 0 || items.length > MAX_QUOTE_ITEMS)
    throw new Error(`A quote needs 1–${MAX_QUOTE_ITEMS} items`);
  const lines = items.map((i) => {
    if (!Number.isInteger(i.quantity) || i.quantity < 1)
      throw new Error('Quantity must be a positive whole number');
    if (!Number.isInteger(i.unitPricePaise) || i.unitPricePaise < 0)
      throw new Error('Price must be whole paise');
    return { ...i, lineTotalPaise: i.quantity * i.unitPricePaise };
  });
  const subtotal = lines.reduce((s, l) => s + l.lineTotalPaise, 0);
  return { lines, subtotalPaise: subtotal, totalPaise: subtotal };
}
