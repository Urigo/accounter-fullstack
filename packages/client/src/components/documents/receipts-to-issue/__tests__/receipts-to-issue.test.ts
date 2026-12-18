import { describe, expect, it } from 'vitest';
import { ChargeFilterType, ChargeSortByField, ChargeType } from '../../../../gql/graphql.js';
import type { TimelessDateString } from '../../../../helpers/dates.js';
import {
  nextChargeIds,
  paidOn,
  RECEIPT_CHARGE_TYPES,
  receiptsToIssueFilter,
} from '../receipts-to-issue.js';

const date = (value: string) => value as TimelessDateString;

describe('receiptsToIssueFilter', () => {
  it('asks for income with no receipt, oldest payment first', () => {
    expect(receiptsToIssueFilter(null, date('2026-12-18'))).toEqual({
      chargesType: ChargeFilterType.Income,
      withoutReceipt: true,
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
