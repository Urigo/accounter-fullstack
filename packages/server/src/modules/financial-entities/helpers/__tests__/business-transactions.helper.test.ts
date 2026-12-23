import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { RawBusinessTransactionsSum } from '../../../../shared/types/index.js';
import {
  applyOpeningBalances,
  closeProfitLossBalances,
  handleBusinessLedgerRecord,
  isProfitLossSortCode,
} from '../business-transactions.helper.js';

const LOCAL = Currency.Ils;

const BANK = 'bank'; // balance sheet, activity before and during the period
const CUSTOMER = 'customer'; // balance sheet, activity only before the period
const REVENUE = 'revenue'; // profit & loss, activity before and during the period
const EXPENSE = 'expense'; // profit & loss, activity only before the period
const SUPPLIER = 'supplier'; // balance sheet, activity only during the period

const PROFIT_LOSS = new Set([REVENUE, EXPENSE]);

/** Books one ledger record: credit one account, debit another, in the local currency. */
function book(
  sums: Record<string, RawBusinessTransactionsSum>,
  credit: string,
  debit: string,
  amount: number,
) {
  handleBusinessLedgerRecord(sums, credit, LOCAL, true, String(amount), null, LOCAL);
  handleBusinessLedgerRecord(sums, debit, LOCAL, false, String(amount), null, LOCAL);
}

function closing(sum: RawBusinessTransactionsSum): number {
  return (sum.openingBalance ?? 0) + sum[LOCAL].total;
}

function books() {
  // earlier years
  const prior: Record<string, RawBusinessTransactionsSum> = {};
  book(prior, REVENUE, CUSTOMER, 1000); // invoice
  book(prior, CUSTOMER, BANK, 600); // partly paid
  book(prior, BANK, EXPENSE, 200); // an expense paid from the bank

  // the period
  const period: Record<string, RawBusinessTransactionsSum> = {};
  book(period, REVENUE, BANK, 500); // a cash sale
  book(period, SUPPLIER, BANK, 50); // a refund from a supplier

  // inception to the end of the period
  const inception: Record<string, RawBusinessTransactionsSum> = {};
  book(inception, REVENUE, CUSTOMER, 1000);
  book(inception, CUSTOMER, BANK, 600);
  book(inception, BANK, EXPENSE, 200);
  book(inception, REVENUE, BANK, 500);
  book(inception, SUPPLIER, BANK, 50);

  return { prior, period, inception };
}

describe('isProfitLossSortCode', () => {
  it('takes 800 to 999 as profit and loss', () => {
    expect(isProfitLossSortCode(800)).toBe(true);
    expect(isProfitLossSortCode(940)).toBe(true);
    expect(isProfitLossSortCode(999)).toBe(true);
  });

  it('takes every other sort code, or none, as balance sheet', () => {
    expect(isProfitLossSortCode(100)).toBe(false);
    expect(isProfitLossSortCode(799)).toBe(false);
    expect(isProfitLossSortCode(1000)).toBe(false);
    expect(isProfitLossSortCode(null)).toBe(false);
    expect(isProfitLossSortCode(undefined)).toBe(false);
  });
});

describe('applyOpeningBalances', () => {
  function apply() {
    const { prior, period, inception } = books();
    const result = applyOpeningBalances(period, prior, id => PROFIT_LOSS.has(id), LOCAL);
    return { ...result, inception };
  }

  it('carries a balance-sheet account with earlier activity forward', () => {
    const { sums, inception } = apply();
    // before: debited 600 from the customer, credited 200 for the expense
    expect(sums[BANK].openingBalance).toBe(-400);
    expect(sums[BANK][LOCAL].debit).toBe(550);
    expect(closing(sums[BANK])).toBe(-950);
    expect(closing(sums[BANK])).toBe(inception[BANK][LOCAL].total);
  });

  it('adds a balance-sheet account with no movement in the period', () => {
    const { sums, inception } = apply();
    expect(sums[CUSTOMER]).toBeDefined();
    expect(sums[CUSTOMER].openingBalance).toBe(-400);
    expect(sums[CUSTOMER][LOCAL].credit).toBe(0);
    expect(sums[CUSTOMER][LOCAL].debit).toBe(0);
    expect(closing(sums[CUSTOMER])).toBe(inception[CUSTOMER][LOCAL].total);
  });

  it('opens a profit and loss account with earlier activity at zero', () => {
    const { sums } = apply();
    expect(sums[REVENUE].openingBalance).toBe(0);
    expect(closing(sums[REVENUE])).toBe(500);
    // no movement in the period: no row
    expect(sums[EXPENSE]).toBeUndefined();
  });

  it('opens an account with no earlier activity at zero', () => {
    const { sums, inception } = apply();
    expect(sums[SUPPLIER].openingBalance).toBe(0);
    expect(closing(sums[SUPPLIER])).toBe(50);
    expect(closing(sums[SUPPLIER])).toBe(inception[SUPPLIER][LOCAL].total);
  });

  it('puts the earlier profit and loss result on the prior-years line, keeping the balance', () => {
    const { sums, priorYearsResult } = apply();
    // revenue 1000 less expense 200
    expect(priorYearsResult).toBe(800);
    const closingTotal = Object.values(sums).reduce((total, sum) => total + closing(sum), 0);
    expect(closingTotal + priorYearsResult).toBeCloseTo(0);
  });
});

describe('closeProfitLossBalances', () => {
  const isProfitLoss = (id: string) => PROFIT_LOSS.has(id);

  it('keeps balance-sheet balances and sums profit and loss balances into the prior years result', () => {
    const { openingBalances, priorYearsResult } = closeProfitLossBalances(
      [
        [BANK, -400],
        [CUSTOMER, -400],
        [REVENUE, 1000],
        [EXPENSE, -200],
      ],
      isProfitLoss,
    );

    expect(Object.fromEntries(openingBalances)).toEqual({ [BANK]: -400, [CUSTOMER]: -400 });
    expect(priorYearsResult).toBe(800);
  });

  it('returns nothing for books with no earlier records', () => {
    const { openingBalances, priorYearsResult } = closeProfitLossBalances([], isProfitLoss);

    expect(openingBalances.size).toBe(0);
    expect(priorYearsResult).toBe(0);
  });
});
