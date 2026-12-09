import { describe, expect, it } from 'vitest';

import { commissionOn, finalBill, paymentMachine } from './payments.js';
import { quoteMachine, quoteTotals } from './quotes.js';

describe('quotes', () => {
  it('totals line items in whole paise', () => {
    expect(
      quoteTotals([
        { kind: 'PART', description: 'Battery 35Ah', quantity: 1, unitPricePaise: 450000 },
        { kind: 'LABOUR', description: 'Fitting', quantity: 1, unitPricePaise: 20000 },
      ]),
    ).toMatchObject({ subtotalPaise: 470000, totalPaise: 470000 });
  });

  it('rejects empty quotes, fractional quantities and fractional paise', () => {
    expect(() => quoteTotals([])).toThrow();
    expect(() =>
      quoteTotals([{ kind: 'PART', description: 'x', quantity: 1.5, unitPricePaise: 100 }]),
    ).toThrow();
    expect(() =>
      quoteTotals([{ kind: 'PART', description: 'x', quantity: 1, unitPricePaise: 10.5 }]),
    ).toThrow();
  });

  it('lets only the customer decide and only the mechanic withdraw', () => {
    expect(quoteMachine.can('SUBMITTED', 'APPROVE', 'GUEST')).toBe(true);
    expect(quoteMachine.can('SUBMITTED', 'APPROVE', 'MECHANIC')).toBe(false);
    expect(quoteMachine.can('SUBMITTED', 'WITHDRAW', 'CUSTOMER')).toBe(false);
    expect(quoteMachine.can('APPROVED', 'REJECT', 'CUSTOMER')).toBe(false);
  });
});

describe('payments', () => {
  it('needs the mechanic to record and the customer to confirm before settling', () => {
    expect(paymentMachine.can('PENDING', 'CONFIRM', 'CUSTOMER')).toBe(false);
    expect(paymentMachine.next('PENDING', 'RECORD', 'MECHANIC')).toBe('RECORDED_BY_MECHANIC');
    expect(paymentMachine.next('RECORDED_BY_MECHANIC', 'CONFIRM', 'GUEST')).toBe(
      'CONFIRMED_BY_CUSTOMER',
    );
    expect(paymentMachine.next('CONFIRMED_BY_CUSTOMER', 'SETTLE', 'SYSTEM')).toBe('SETTLED');
  });

  it('sends disputes to admin, who settles or resets', () => {
    expect(paymentMachine.next('RECORDED_BY_MECHANIC', 'DISPUTE', 'CUSTOMER')).toBe('DISPUTED');
    expect(paymentMachine.can('DISPUTED', 'RESOLVE', 'CUSTOMER')).toBe(false);
    expect(paymentMachine.next('DISPUTED', 'RESET', 'ADMIN')).toBe('PENDING');
  });
});

describe('finalBill', () => {
  const estimateLines = [
    { code: 'BASE', amountPaise: 15000 },
    { code: 'NIGHT_SURCHARGE', amountPaise: 3750 },
  ];

  it('adds approved quotes to the confirmed estimate', () => {
    const bill = finalBill({
      estimateLines,
      visitFeePaise: 10000,
      visitFeeOnly: false,
      approvedQuotes: [{ id: 'q', totalPaise: 20000 }],
    });
    expect(bill.totalPaise).toBe(38750);
    expect(bill.lines.map((l) => l.code)).toEqual(['BASE', 'NIGHT_SURCHARGE', 'QUOTE']);
  });

  it('charges only the visit fee after a rejected quote, keeping earlier approved work', () => {
    expect(
      finalBill({ estimateLines, visitFeePaise: 10000, visitFeeOnly: true, approvedQuotes: [] }),
    ).toEqual({
      lines: [{ code: 'VISIT_FEE', amountPaise: 10000 }],
      totalPaise: 10000,
    });
    expect(
      finalBill({
        estimateLines,
        visitFeePaise: 10000,
        visitFeeOnly: true,
        approvedQuotes: [{ id: 'q', totalPaise: 5000 }],
      }).totalPaise,
    ).toBe(15000);
  });

  it('computes commission in basis points', () => {
    expect(commissionOn(38750, 0)).toBe(0);
    expect(commissionOn(38750, 1000)).toBe(3875);
  });
});
