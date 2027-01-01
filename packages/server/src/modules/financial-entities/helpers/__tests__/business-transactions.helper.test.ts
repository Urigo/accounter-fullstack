import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { RawBusinessTransactionsSum } from '../../../../shared/types/index.js';
import {
  accountOpeningBalance,
  applyOpeningBalances,
  closeProfitLossBalances,
  handleBusinessLedgerRecord,
  isProfitLossSortCode,
  transferIncomeToRetainedEarnings,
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

const RETAINED = 'retained-earnings'; // balance sheet, in equity

describe('applyOpeningBalances in foreign currencies', () => {
  const USD = Currency.Usd;

  /** Books one dollar record, worth `rate` in the local currency for each dollar. */
  function bookUsd(
    sums: Record<string, RawBusinessTransactionsSum>,
    credit: string,
    debit: string,
    dollars: number,
    rate: number,
  ) {
    const local = String(dollars * rate);
    handleBusinessLedgerRecord(sums, credit, USD, true, local, String(dollars), LOCAL);
    handleBusinessLedgerRecord(sums, debit, USD, false, local, String(dollars), LOCAL);
  }

  function apply(retainedEarningsAccountId?: string) {
    const prior: Record<string, RawBusinessTransactionsSum> = {};
    bookUsd(prior, REVENUE, CUSTOMER, 100, 3);
    bookUsd(prior, CUSTOMER, BANK, 40, 3.5);
    const period: Record<string, RawBusinessTransactionsSum> = {};
    bookUsd(period, REVENUE, BANK, 10, 4);
    book(period, SUPPLIER, BANK, 50);
    return applyOpeningBalances(
      period,
      prior,
      id => PROFIT_LOSS.has(id),
      LOCAL,
      retainedEarningsAccountId,
    );
  }

  it('opens a balance sheet account at its foreign balance, with or without movement', () => {
    const { sums } = apply();
    expect(sums[BANK].foreignOpeningBalances).toEqual({ [USD]: -40 });
    expect(sums[BANK][USD].total).toBe(-10);
    expect(sums[CUSTOMER].foreignOpeningBalances).toEqual({ [USD]: -60 });
  });

  it('opens a profit and loss account, and one with no earlier activity, with none', () => {
    const { sums } = apply();
    expect(sums[REVENUE].foreignOpeningBalances).toEqual({});
    expect(sums[SUPPLIER].foreignOpeningBalances).toEqual({});
  });

  it("keeps the prior years' result out of the foreign balances of retained earnings", () => {
    const { sums, priorYearsResult } = apply('retained');
    expect(priorYearsResult).toBe(300);
    expect(sums.retained.openingBalance).toBe(300);
    expect(sums.retained.foreignOpeningBalances ?? {}).toEqual({});
  });

  it('keeps the foreign movement in the income transfer, and marks the accounts it closed', () => {
    const { sums } = apply('retained');
    const { sums: after, periodResult } = transferIncomeToRetainedEarnings(
      sums,
      id => PROFIT_LOSS.has(id),
      LOCAL,
      'retained',
    );

    expect(periodResult).toBe(40);
    expect(after[REVENUE][LOCAL].total).toBe(0);
    expect(after[REVENUE][USD]).toEqual({ credit: 10, debit: 0, total: 10 });
    expect(after[REVENUE].closedByIncomeTransfer).toBe(true);
    // nothing in dollars moves to retained earnings, and the balance sheet accounts stay open
    expect(after.retained[USD].total).toBe(0);
    for (const id of [BANK, CUSTOMER, 'retained']) {
      expect(after[id].closedByIncomeTransfer).toBeUndefined();
    }
    expect(after[BANK].foreignOpeningBalances).toEqual({ [USD]: -40 });
  });

  it('takes the shekel as a foreign currency for a business with another local one', () => {
    const prior: Record<string, RawBusinessTransactionsSum> = {};
    handleBusinessLedgerRecord(prior, CUSTOMER, Currency.Ils, false, '100', '350', USD);
    handleBusinessLedgerRecord(prior, REVENUE, Currency.Ils, true, '100', '350', USD);
    const { sums, priorYearsResult } = applyOpeningBalances(
      {},
      prior,
      id => PROFIT_LOSS.has(id),
      USD,
    );

    expect(sums[CUSTOMER].openingBalance).toBe(-100);
    expect(sums[CUSTOMER].foreignOpeningBalances).toEqual({ [Currency.Ils]: -350 });
    expect(priorYearsResult).toBe(100);
  });

  it('takes the float noise of a settled account as no balance', () => {
    const prior: Record<string, RawBusinessTransactionsSum> = {};
    bookUsd(prior, CUSTOMER, BANK, 0.1, 1);
    bookUsd(prior, CUSTOMER, BANK, 0.2, 1);
    bookUsd(prior, BANK, CUSTOMER, 0.3, 1);
    expect(prior[CUSTOMER][USD].total).not.toBe(0);

    const { sums } = applyOpeningBalances({}, prior, () => false, LOCAL);
    expect(sums[CUSTOMER].foreignOpeningBalances).toEqual({});
  });
});

describe('applyOpeningBalances with a retained earnings account', () => {
  it("opens the account at the prior years' result, with a row of its own", () => {
    const { prior, period } = books();
    const { sums, priorYearsResult } = applyOpeningBalances(
      period,
      prior,
      id => PROFIT_LOSS.has(id),
      LOCAL,
      RETAINED,
    );

    expect(priorYearsResult).toBe(800);
    expect(sums[RETAINED].openingBalance).toBe(800);
    expect(sums[RETAINED][LOCAL]).toEqual({ credit: 0, debit: 0, total: 0 });
    // every other row is what it is without the account
    const plain = applyOpeningBalances(books().period, books().prior, id => PROFIT_LOSS.has(id), LOCAL);
    for (const [id, sum] of Object.entries(plain.sums)) {
      expect(sums[id]).toEqual(sum);
    }
    // the rows alone add up to zero: no line of its own is needed
    const closingTotal = Object.values(sums).reduce((total, sum) => total + closing(sum), 0);
    expect(closingTotal).toBeCloseTo(0);
  });

  it('adds the result to a balance the account already has', () => {
    const { prior, period } = books();
    book(prior, RETAINED, BANK, 70); // an opening entry posted on the account
    const { sums } = applyOpeningBalances(period, prior, id => PROFIT_LOSS.has(id), LOCAL, RETAINED);

    expect(sums[RETAINED].openingBalance).toBe(870);
  });
});

describe('transferIncomeToRetainedEarnings', () => {
  const isProfitLoss = (id: string) => PROFIT_LOSS.has(id);

  /** A year with opening balances, a sale of 500 and an expense of 120: a profit of 380. */
  function yearSums(retainedEarningsAccountId: string | null) {
    const { prior, period } = books();
    book(period, BANK, EXPENSE, 120);
    return applyOpeningBalances(period, prior, isProfitLoss, LOCAL, retainedEarningsAccountId).sums;
  }

  const totals = (sums: Record<string, RawBusinessTransactionsSum>) =>
    Object.values(sums).reduce(
      (total, sum) => ({
        debit: total.debit + sum[LOCAL].debit,
        credit: total.credit + sum[LOCAL].credit,
        closing: total.closing + closing(sum),
      }),
      { debit: 0, credit: 0, closing: 0 },
    );

  it('closes every profit and loss account to zero by a movement opposite to its balance', () => {
    const { sums } = transferIncomeToRetainedEarnings(yearSums(RETAINED), isProfitLoss, LOCAL, RETAINED);

    expect(sums[REVENUE][LOCAL]).toEqual({ credit: 500, debit: 500, total: 0 });
    expect(sums[EXPENSE][LOCAL]).toEqual({ credit: 120, debit: 120, total: 0 });
    expect(closing(sums[REVENUE])).toBe(0);
    expect(closing(sums[EXPENSE])).toBe(0);
  });

  it("credits the year's profit to the retained earnings account, on top of the prior years", () => {
    const { sums, periodResult } = transferIncomeToRetainedEarnings(
      yearSums(RETAINED),
      isProfitLoss,
      LOCAL,
      RETAINED,
    );

    expect(periodResult).toBe(380);
    expect(sums[RETAINED].openingBalance).toBe(800);
    expect(sums[RETAINED][LOCAL]).toEqual({ credit: 380, debit: 0, total: 380 });
    expect(closing(sums[RETAINED])).toBe(1180);
  });

  it('balances before and after: total debits equal total credits, and the closings add up to zero', () => {
    const before = totals(yearSums(RETAINED));
    expect(before.debit).toBeCloseTo(before.credit);
    expect(before.closing).toBeCloseTo(0);

    const after = totals(
      transferIncomeToRetainedEarnings(yearSums(RETAINED), isProfitLoss, LOCAL, RETAINED).sums,
    );
    expect(after.debit).toBeCloseTo(after.credit);
    expect(after.closing).toBeCloseTo(0);
  });

  it("moves exactly the year's profit: nothing else differs between the two states", () => {
    const before = yearSums(RETAINED);
    const { sums: after, periodResult } = transferIncomeToRetainedEarnings(
      yearSums(RETAINED),
      isProfitLoss,
      LOCAL,
      RETAINED,
    );

    const moved = Object.fromEntries(
      Object.keys(after)
        .map(id => [id, closing(after[id]) - closing(before[id])] as const)
        .filter(([, difference]) => difference !== 0),
    );
    expect(moved).toEqual({ [REVENUE]: -500, [EXPENSE]: 120, [RETAINED]: 380 });
    expect(moved[RETAINED]).toBe(periodResult);
    expect(moved[REVENUE] + moved[EXPENSE]).toBe(-periodResult);
  });

  it('debits a loss to the retained earnings account', () => {
    const period: Record<string, RawBusinessTransactionsSum> = {};
    book(period, BANK, EXPENSE, 300);
    book(period, REVENUE, BANK, 100);
    const { sums, periodResult } = transferIncomeToRetainedEarnings(period, isProfitLoss, LOCAL, RETAINED);

    expect(periodResult).toBe(-200);
    expect(sums[RETAINED][LOCAL]).toEqual({ credit: 0, debit: 200, total: -200 });
    const after = totals(sums);
    expect(after.debit).toBe(after.credit);
  });

  it('with no retained earnings account: closes the accounts and returns the result for a line of its own', () => {
    const { sums, periodResult } = transferIncomeToRetainedEarnings(
      yearSums(null),
      isProfitLoss,
      LOCAL,
      null,
    );

    expect(sums[RETAINED]).toBeUndefined();
    expect(closing(sums[REVENUE])).toBe(0);
    expect(periodResult).toBe(380);
    // the rows, the prior years' line (800) and the transfer line (380 on the credit side) balance
    const after = totals(sums);
    expect(after.debit).toBeCloseTo(after.credit + periodResult);
    expect(after.closing + 800 + periodResult).toBeCloseTo(0);
  });

  it('leaves balance sheet accounts and foreign currency sums as they are', () => {
    const period: Record<string, RawBusinessTransactionsSum> = {};
    handleBusinessLedgerRecord(period, REVENUE, Currency.Usd, true, '370', '100', LOCAL);
    handleBusinessLedgerRecord(period, BANK, Currency.Usd, false, '370', '100', LOCAL);
    const bankBefore = structuredClone(period[BANK]);
    const { sums } = transferIncomeToRetainedEarnings(period, isProfitLoss, LOCAL, RETAINED);

    expect(sums[BANK]).toEqual(bankBefore);
    expect(sums[REVENUE][Currency.Usd]).toEqual({ credit: 100, debit: 0, total: 100 });
    expect(sums[REVENUE][LOCAL].total).toBe(0);
  });
});

describe('accountOpeningBalance', () => {
  const isProfitLossEntity = (id: string) => PROFIT_LOSS.has(id);
  // before 1 January: the books of the earlier years
  const balancesBeforeYear = new Map([
    [BANK, -470],
    [CUSTOMER, -400],
    [REVENUE, 1000],
    [EXPENSE, -200],
    [RETAINED, 70],
  ]);
  // before 1 July of the same year: a sale of 500 and an expense of 120 since 1 January
  const balancesBeforeJuly = new Map([
    [BANK, -850],
    [CUSTOMER, -400],
    [REVENUE, 1500],
    [EXPENSE, -320],
    [RETAINED, 70],
  ]);
  const yearStart = (accountId: string, retainedEarningsAccountId: string | null = RETAINED) =>
    accountOpeningBalance({
      accountId,
      balancesBeforePeriod: balancesBeforeYear,
      balancesBeforeYear,
      isProfitLossEntity,
      retainedEarningsAccountId,
    });
  const midYear = (accountId: string) =>
    accountOpeningBalance({
      accountId,
      balancesBeforePeriod: balancesBeforeJuly,
      balancesBeforeYear,
      isProfitLossEntity,
      retainedEarningsAccountId: RETAINED,
    });

  it('opens a balance sheet account at its balance before the period', () => {
    expect(yearStart(BANK)).toBe(-470);
    expect(midYear(BANK)).toBe(-850);
    expect(yearStart(SUPPLIER)).toBe(0);
  });

  it('opens a profit and loss account at zero on 1 January, and at the year so far mid-year', () => {
    expect(yearStart(REVENUE)).toBe(0);
    expect(yearStart(EXPENSE)).toBe(0);
    expect(midYear(REVENUE)).toBe(500);
    expect(midYear(EXPENSE)).toBe(-120);
  });

  it("opens the retained earnings account at its own balance plus the earlier years' result", () => {
    expect(yearStart(RETAINED)).toBe(870);
    // the year so far is still on the profit and loss accounts
    expect(midYear(RETAINED)).toBe(870);
  });

  it('opens it at its own balance alone when the business has no such account set', () => {
    expect(yearStart(RETAINED, null)).toBe(70);
  });

  it('the openings of all the accounts add up to zero', () => {
    for (const open of [yearStart, midYear]) {
      const total = [BANK, CUSTOMER, REVENUE, EXPENSE, RETAINED].reduce(
        (sum, accountId) => sum + open(accountId),
        0,
      );
      expect(total).toBe(0);
    }
  });
});
