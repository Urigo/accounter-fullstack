import { describe, expect, it } from 'vitest';
import { ChargeFilterType, ChargeSortByField, ChargeType } from '../../../../gql/graphql.js';
import type { TimelessDateString } from '../../../../helpers/dates.js';
import {
  awaitingSince,
  byPaymentAwaitingReceipt,
  nextChargeIds,
  paidOn,
  RECEIPT_CHARGE_TYPES,
  receiptsToIssueFilter,
} from '../receipts-to-issue.js';

const date = (value: string) => value as TimelessDateString;

describe('receiptsToIssueFilter', () => {
  it('asks for income with a payment awaiting its receipt, oldest payment first', () => {
    expect(receiptsToIssueFilter(null, date('2026-12-18'))).toEqual({
      chargesType: ChargeFilterType.Income,
      withPaymentsAwaitingReceipt: true,
      byChargeTypes: RECEIPT_CHARGE_TYPES,
      fromAnyDate: '2025-12-18',
      sortBy: { field: ChargeSortByField.Date, asc: true },
    });
  });

  it('leaves out bank deposits and foreign securities, which move the owner’s own money', () => {
    expect(RECEIPT_CHARGE_TYPES).not.toContain(ChargeType.BankDeposit);
    expect(RECEIPT_CHARGE_TYPES).not.toContain(ChargeType.ForeignSecurities);
    expect(RECEIPT_CHARGE_TYPES).toHaveLength(Object.values(ChargeType).length - 2);
  });

  it('goes back a year, or to the day after the ledger lock when that is later', () => {
    expect(receiptsToIssueFilter('2025-06-30', date('2026-12-18')).fromAnyDate).toBe('2025-12-18');
    expect(receiptsToIssueFilter('2026-06-30', date('2026-12-18')).fromAnyDate).toBe('2026-07-01');
  });
});

describe('paidOn', () => {
  it('takes the debit date of the income, not of a SWIFT fee booked earlier', () => {
    expect(
      paidOn([
        { effectiveDate: date('2026-03-06'), isFee: true },
        { effectiveDate: date('2026-03-10'), isFee: false },
      ]),
    ).toBe('2026-03-10');
  });

  it('takes the earliest of several incomes', () => {
    expect(
      paidOn([
        { effectiveDate: date('2026-03-12'), isFee: false },
        { effectiveDate: date('2026-03-10'), isFee: null },
      ]),
    ).toBe('2026-03-10');
  });

  it('falls back to the fees when there is nothing else, and to nothing without dates', () => {
    expect(paidOn([{ effectiveDate: date('2026-03-06'), isFee: true }])).toBe('2026-03-06');
    expect(paidOn([{ effectiveDate: null, isFee: false }])).toBeNull();
    expect(paidOn([])).toBeNull();
  });
});

describe('byPaymentAwaitingReceipt', () => {
  const charge = (id: string, paid: string[], awaiting?: string[]) => ({
    id,
    transactions: paid.map(day => ({ effectiveDate: date(day), isFee: false })),
    metadata: awaiting
      ? { paymentsAwaitingReceipt: awaiting.map(day => ({ effectiveDate: date(day) })) }
      : null,
  });

  it('dates a charge paid in parts by its first payment still waiting for a receipt', () => {
    expect(awaitingSince(charge('a', ['2026-12-09', '2026-12-17'], ['2026-12-17']))).toBe(
      '2026-12-17',
    );
    // Before the field arrives, it falls back to the first payment
    expect(awaitingSince(charge('a', ['2026-12-09', '2026-12-17']))).toBe('2026-12-09');
  });

  it('puts a charge whose first payment has its receipt after charges paid before its next one', () => {
    const partlyReceipted = charge('part', ['2026-12-09', '2026-12-17'], ['2026-12-17']);
    const between = charge('between', ['2026-12-12'], ['2026-12-12']);
    const later = charge('later', ['2026-12-20'], ['2026-12-20']);
    expect(byPaymentAwaitingReceipt([partlyReceipted, between, later]).map(c => c.id)).toEqual([
      'between',
      'part',
      'later',
    ]);
  });

  it('keeps the server order for charges dated the same day', () => {
    const first = charge('first', ['2026-12-12'], ['2026-12-12']);
    const second = charge('second', ['2026-12-12'], ['2026-12-12']);
    expect(byPaymentAwaitingReceipt([first, second]).map(c => c.id)).toEqual(['first', 'second']);
  });
});

describe('nextChargeIds', () => {
  it('marks the first charge of each business, as each numbers its receipts on its own', () => {
    expect(
      nextChargeIds([
        { id: 'a1', ownerId: 'a' },
        { id: 'b1', ownerId: 'b' },
        { id: 'a2', ownerId: 'a' },
        { id: 'b2', ownerId: 'b' },
      ]),
    ).toEqual(new Set(['a1', 'b1']));
    expect(nextChargeIds([])).toEqual(new Set());
  });
});
