import { describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { RawBusinessTransactionsSum } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../../auth/providers/scope.provider.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../../ledger/types.js';
import {
  ClassificationTimeline,
  type EntityHistoryRow,
} from '../../helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../providers/financial-entities.provider.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../business-transactions-sum-from-ledger-records.resolver.js';
import { businessTransactionsResolvers } from '../business-transactions.resolver.js';

/*
 * The year-end trial balance: with includeOpeningBalances and fromDate, every account gets an
 * opening balance from the records before fromDate. Balance-sheet accounts carry it forward; profit
 * and loss accounts (sort codes 800-999) open at zero and their earlier result is priorYearsResult.
 */

const SORT_CODES: Record<string, number> = {
  bank: 100,
  customer: 110,
  revenue: 800,
  expense: 940,
  retained: 600,
};

let recordCount = 0;
function record(
  chargeId: string,
  date: string,
  credit: string,
  debit: string,
  amount: number,
): IGetLedgerRecordsByChargesIdsResult {
  recordCount += 1;
  return {
    id: `record-${recordCount}`,
    charge_id: chargeId,
    owner_id: 'owner',
    credit_entity1: credit,
    credit_entity2: null,
    credit_local_amount1: String(amount),
    credit_local_amount2: null,
    credit_foreign_amount1: null,
    credit_foreign_amount2: null,
    debit_entity1: debit,
    debit_entity2: null,
    debit_local_amount1: String(amount),
    debit_local_amount2: null,
    debit_foreign_amount1: null,
    debit_foreign_amount2: null,
    currency: 'ILS',
    invoice_date: date,
    value_date: date,
    description: null,
    reference1: null,
  } as unknown as IGetLedgerRecordsByChargesIdsResult;
}

const RECORDS: IGetLedgerRecordsByChargesIdsResult[] = [
  // 2024
  record('c1', '2024-03-01', 'revenue', 'customer', 1000),
  record('c2', '2024-04-01', 'customer', 'bank', 600),
  record('c3', '2024-05-01', 'bank', 'expense', 200),
  // 2025
  record('c4', '2025-02-01', 'revenue', 'bank', 500),
  record('c5', '2025-06-01', 'bank', 'expense', 100),
  // 2026, after the period
  record('c6', '2026-01-10', 'revenue', 'bank', 999),
];

/** The scope of a request: `owner` has settings of its own, any other business has none. */
function scopeMock(retainedEarningsTaxCategoryId: string | null, readScope: string[]) {
  const settings: Record<string, unknown> = {
    defaultLocalCurrency: Currency.Ils,
    general: { taxCategories: { retainedEarningsTaxCategoryId } },
  };
  return {
    getReadScope: async () => readScope,
    getBusinessPreference: async (businessId: string, key: string) =>
      businessId === 'owner' ? settings[key] : null,
  };
}

/** The account had this sort code until the end of the year, and the one of SORT_CODES since. */
const hadSortCode = (id: string, untilYear: number, sortCode: number): EntityHistoryRow => ({
  financial_entity_id: id,
  field: 'SORT_CODE',
  until_year: untilYear,
  int_value: sortCode,
  bool_value: null,
});

const timelineMock = (history: EntityHistoryRow[]) => ({
  getTimeline: async () => new ClassificationTimeline(history),
});

function makeContext(
  retainedEarningsTaxCategoryId: string | null,
  readScope: string[],
  history: EntityHistoryRow[] = [],
) {
  const providers = new Map<unknown, unknown>([
    [ClassificationHistoryProvider, timelineMock(history)],
    [ScopeProvider, scopeMock(retainedEarningsTaxCategoryId, readScope)],
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: 'owner',
          defaultLocalCurrency: Currency.Ils,
          general: { taxCategories: { retainedEarningsTaxCategoryId } },
        }),
      },
    ],
    [
      LedgerProvider,
      {
        // the records in the date range, as the SQL query filters them by invoice date
        getLedgerRecordsByEntities: async ({
          fromDate,
          toDate,
        }: {
          fromDate?: string | null;
          toDate?: string | null;
        }) =>
          RECORDS.filter(
            r => (!fromDate || r.invoice_date >= fromDate) && (!toDate || r.invoice_date <= toDate),
          ),
      },
    ],
    [
      FinancialEntitiesProvider,
      {
        getFinancialEntityByIdLoader: {
          loadMany: async (ids: string[]) =>
            ids.map(id => ({ id, sort_code: SORT_CODES[id] ?? null, type: 'tax_category' })),
        },
        getAllFinancialEntities: async () => [],
      },
    ],
  ]);
  return { injector: { get: (token: unknown) => providers.get(token) } } as never;
}

async function run(
  filters: Record<string, unknown>,
  retainedEarningsTaxCategoryId: string | null = null,
  readScope: string[] = ['owner'],
  history: EntityHistoryRow[] = [],
) {
  const result = await businessTransactionsSumFromLedgerRecords!(
    {},
    { filters },
    makeContext(retainedEarningsTaxCategoryId, readScope, history),
    {} as never,
  );
  if (!('businessTransactionsSum' in result)) {
    throw new Error('expected a successful result');
  }
  const byId = Object.fromEntries(
    (result.businessTransactionsSum as RawBusinessTransactionsSum[]).map(sum => [
      sum.businessId,
      sum,
    ]),
  );
  return {
    byId,
    priorYearsResult: result.priorYearsResult,
    periodResult: result.periodResult,
    retainedEarningsAccount: result.retainedEarningsAccount as { id: string } | null | undefined,
  };
}

const closing = (sum: RawBusinessTransactionsSum) => (sum.openingBalance ?? 0) + sum.ILS.total;

describe('businessTransactionsSumFromLedgerRecords with opening balances', () => {
  const YEAR = { fromDate: '2025-01-01', toDate: '2025-12-31' };

  it('leaves opening balances out unless asked', async () => {
    const { byId, priorYearsResult } = await run(YEAR);
    expect(byId.bank.openingBalance).toBeUndefined();
    expect(byId.customer).toBeUndefined();
    expect(priorYearsResult).toBeNull();
  });

  it('closes balance-sheet accounts at their balance from inception', async () => {
    const { byId } = await run({ ...YEAR, includeOpeningBalances: true });
    const { byId: inception } = await run({ toDate: YEAR.toDate });

    for (const id of ['bank', 'customer']) {
      expect(closing(byId[id])).toBeCloseTo(inception[id].ILS.total);
    }
    expect(byId.bank.openingBalance).toBe(-400);
    // no movement in 2025, still on the trial balance
    expect(byId.customer.openingBalance).toBe(-400);
    expect(byId.customer.ILS.debit).toBe(0);
  });

  it('shows only the year on profit and loss accounts, and the rest as prior years', async () => {
    const { byId, priorYearsResult } = await run({ ...YEAR, includeOpeningBalances: true });
    expect(byId.revenue.openingBalance).toBe(0);
    expect(closing(byId.revenue)).toBe(500);
    expect(byId.expense.openingBalance).toBe(0);
    expect(closing(byId.expense)).toBe(-100);
    expect(priorYearsResult?.raw).toBe(800);
  });

  it('balances: closing balances and the prior-years line sum to zero', async () => {
    const { byId, priorYearsResult } = await run({ ...YEAR, includeOpeningBalances: true });
    const total = Object.values(byId).reduce((sum, account) => sum + closing(account), 0);
    expect(total + (priorYearsResult?.raw ?? 0)).toBeCloseTo(0);
  });
});

/*
 * The one choice of the trial balance: before the income transfer (the default) or after it. The
 * year 2025 of the books above: revenue 500, expense 100, a profit of 400; earlier years 800.
 */
describe('businessTransactionsSumFromLedgerRecords after income transfer', () => {
  const YEAR = { fromDate: '2025-01-01', toDate: '2025-12-31', includeOpeningBalances: true };
  const AFTER = { ...YEAR, afterIncomeTransfer: true };

  const totals = (byId: Record<string, RawBusinessTransactionsSum>) =>
    Object.values(byId).reduce(
      (total, sum) => ({
        debit: total.debit + sum.ILS.debit,
        credit: total.credit + sum.ILS.credit,
        closing: total.closing + closing(sum),
      }),
      { debit: 0, credit: 0, closing: 0 },
    );

  describe('with a retained earnings account', () => {
    it('unchecked: the year on income and expense accounts, prior years alone on retained earnings', async () => {
      const { byId, priorYearsResult, periodResult, retainedEarningsAccount } = await run(
        YEAR,
        'retained',
      );

      expect(closing(byId.revenue)).toBe(500);
      expect(closing(byId.expense)).toBe(-100);
      expect(byId.retained.openingBalance).toBe(800);
      expect(closing(byId.retained)).toBe(800);
      expect(retainedEarningsAccount?.id).toBe('retained');
      expect(priorYearsResult?.raw).toBe(800);
      expect(periodResult).toBeNull();
    });

    it("checked: income and expense accounts at zero, and the year's profit added to retained earnings", async () => {
      const { byId, periodResult } = await run(AFTER, 'retained');

      expect(closing(byId.revenue)).toBe(0);
      expect(closing(byId.expense)).toBe(0);
      expect(byId.retained.openingBalance).toBe(800);
      expect(byId.retained.ILS.credit).toBe(400);
      expect(closing(byId.retained)).toBe(1200);
      expect(periodResult?.raw).toBe(400);
    });

    it('total debits equal total credits in both states, with no line outside the accounts', async () => {
      for (const filters of [YEAR, AFTER]) {
        const { byId } = await run(filters, 'retained');
        const { debit, credit, closing: closingTotal } = totals(byId);
        expect(debit).toBeCloseTo(credit);
        expect(closingTotal).toBeCloseTo(0);
      }
    });

    it("checked minus unchecked moves exactly the year's profit", async () => {
      const unchecked = await run(YEAR, 'retained');
      const checked = await run(AFTER, 'retained');

      const moved: Record<string, number> = {};
      for (const id of Object.keys(checked.byId)) {
        const difference = closing(checked.byId[id]) - closing(unchecked.byId[id]);
        if (difference !== 0) {
          moved[id] = difference;
        }
      }
      expect(moved).toEqual({ revenue: -500, expense: 100, retained: 400 });
      expect(moved.retained).toBe(checked.periodResult?.raw);
      // balance sheet accounts are the same rows in both states
      for (const id of ['bank', 'customer']) {
        expect(checked.byId[id]).toEqual(unchecked.byId[id]);
      }
    });

    it('keeps the figures of the accounts as they were before the account was set', async () => {
      const without = await run(YEAR);
      const withAccount = await run(YEAR, 'retained');

      for (const id of Object.keys(without.byId)) {
        expect(withAccount.byId[id]).toEqual(without.byId[id]);
      }
      // the same amount, on the account's row instead of a line of its own
      expect(withAccount.byId.retained.openingBalance).toBe(without.priorYearsResult?.raw);
    });
  });

  describe('with no retained earnings account', () => {
    it('never fails: the amounts come back for lines of their own', async () => {
      const { byId, priorYearsResult, periodResult, retainedEarningsAccount } = await run(AFTER);

      expect(retainedEarningsAccount).toBeNull();
      expect(byId.retained).toBeUndefined();
      expect(closing(byId.revenue)).toBe(0);
      expect(closing(byId.expense)).toBe(0);
      expect(priorYearsResult?.raw).toBe(800);
      expect(periodResult?.raw).toBe(400);
    });

    it('balances in both states once the lines are counted', async () => {
      const unchecked = await run(YEAR);
      const before = totals(unchecked.byId);
      expect(before.debit).toBeCloseTo(before.credit);
      expect(before.closing + 800).toBeCloseTo(0);

      const checked = await run(AFTER);
      const after = totals(checked.byId);
      // the transfer line is a credit of the profit
      expect(after.debit).toBeCloseTo(after.credit + 400);
      expect(after.closing + 800 + 400).toBeCloseTo(0);
    });
  });

  it('treats an account with a profit and loss sort code as not set', async () => {
    const { byId, retainedEarningsAccount, periodResult } = await run(AFTER, 'expense');

    expect(retainedEarningsAccount).toBeNull();
    expect(closing(byId.expense)).toBe(0);
    expect(periodResult?.raw).toBe(400);
  });

  it("leaves the account out when the report is of another business's books", async () => {
    const { byId, retainedEarningsAccount } = await run(
      { ...AFTER, ownerIds: ['another-owner'] },
      'retained',
    );

    expect(retainedEarningsAccount).toBeNull();
    expect(byId.retained).toBeUndefined();
  });

  it('is of the active business when no owner is named and the caller reads several', async () => {
    const { byId, retainedEarningsAccount } = await run(AFTER, 'retained', [
      'owner',
      'another-owner',
    ]);

    expect(retainedEarningsAccount?.id).toBe('retained');
    expect(closing(byId.retained)).toBe(1200);
  });

  it('keeps the lines of their own when several businesses are named', async () => {
    // the records summed are then those of both
    const { byId, priorYearsResult, periodResult, retainedEarningsAccount } = await run(
      { ...AFTER, ownerIds: ['owner', 'another-owner'] },
      'retained',
      ['owner', 'another-owner'],
    );

    expect(retainedEarningsAccount).toBeNull();
    expect(byId.retained).toBeUndefined();
    expect(priorYearsResult?.raw).toBe(800);
    expect(periodResult?.raw).toBe(400);
  });

  it('uses the account when the business is named, whatever else the caller can read', async () => {
    const { byId, retainedEarningsAccount } = await run(
      { ...AFTER, ownerIds: ['owner'] },
      'retained',
      ['owner', 'another-owner'],
    );

    expect(retainedEarningsAccount?.id).toBe('retained');
    expect(closing(byId.retained)).toBe(1200);
  });

  it('keeps the lines of their own when the report is narrowed to some accounts', async () => {
    const { byId, retainedEarningsAccount } = await run(
      { ...AFTER, businessIDs: ['retained', 'revenue'] },
      'retained',
    );

    // the result of the chosen accounts alone is not the business's retained earnings
    expect(retainedEarningsAccount).toBeNull();
    expect(byId.retained).toBeUndefined();
  });

  it('transfers the result of a period with no opening balances too', async () => {
    const { byId, priorYearsResult, periodResult } = await run(
      { fromDate: '2025-01-01', toDate: '2025-12-31', afterIncomeTransfer: true },
      'retained',
    );

    expect(priorYearsResult).toBeNull();
    expect(periodResult?.raw).toBe(400);
    expect(byId.revenue.ILS.total).toBe(0);
    expect(byId.retained.ILS.total).toBe(400);
    expect(byId.retained.openingBalance).toBeUndefined();
  });
});

/* The opening and closing balances of a row in each foreign currency, as the API returns them. */
describe('foreignCurrenciesSum with opening balances', () => {
  type ForeignSum = Record<
    'credit' | 'debit' | 'total' | 'openingBalance' | 'closingBalance',
    { raw: number } | null
  > & { currency: Currency };

  const foreignOf = async (
    sum: RawBusinessTransactionsSum,
    context: unknown = makeContext(null, ['owner']),
  ) => {
    const resolvers = businessTransactionsResolvers as unknown as {
      BusinessTransactionSum: {
        foreignCurrenciesSum: (parent: unknown, args: unknown, context: unknown) => Promise<ForeignSum[]>;
      };
    };
    const rows = await resolvers.BusinessTransactionSum.foreignCurrenciesSum(
      sum,
      {},
      context,
    );
    return rows.map(row => ({
      currency: row.currency,
      total: row.total?.raw,
      opening: row.openingBalance?.raw ?? null,
      closing: row.closingBalance?.raw ?? null,
    }));
  };

  const usd = (id: string, total: number, extra: Partial<RawBusinessTransactionsSum> = {}) => {
    const zero = { credit: 0, debit: 0, total: 0 };
    return {
      ...Object.fromEntries(Object.values(Currency).map(currency => [currency, { ...zero }])),
      [Currency.Usd]: { credit: Math.max(total, 0), debit: Math.max(-total, 0), total },
      businessId: id,
      fingerprintTuples: [],
      ...extra,
    } as unknown as RawBusinessTransactionsSum;
  };

  it('closes at the opening balance plus the movement', async () => {
    const sum = usd('bank', -10, { openingBalance: 0, foreignOpeningBalances: { USD: -40 } });
    expect(await foreignOf(sum)).toEqual([
      { currency: Currency.Usd, total: -10, opening: -40, closing: -50 },
    ]);
  });

  it('has a currency with an opening balance and no movement', async () => {
    const sum = usd('customer', 0, { openingBalance: 0, foreignOpeningBalances: { USD: -60 } });
    expect(await foreignOf(sum)).toEqual([
      { currency: Currency.Usd, total: 0, opening: -60, closing: -60 },
    ]);
  });

  it('opens at zero in a currency that had no balance', async () => {
    const sum = usd('revenue', 10, { openingBalance: 0, foreignOpeningBalances: {} });
    expect(await foreignOf(sum)).toEqual([
      { currency: Currency.Usd, total: 10, opening: 0, closing: 10 },
    ]);
  });

  it('has no closing balance on an account the income transfer closed, only the movement', async () => {
    const sum = usd('revenue', 10, {
      openingBalance: 0,
      foreignOpeningBalances: {},
      closedByIncomeTransfer: true,
    });
    expect(await foreignOf(sum)).toEqual([
      { currency: Currency.Usd, total: 10, opening: 0, closing: null },
    ]);
  });

  it('leaves out the local currency of the business, whichever it is', async () => {
    const dollarBooks = {
      injector: {
        get: () => ({
          getVerifiedAdminContext: async () => ({ defaultLocalCurrency: Currency.Usd }),
        }),
      },
    };
    const sum = usd('customer', -10, {
      openingBalance: -100,
      foreignOpeningBalances: { ILS: -350 },
    });
    expect(await foreignOf(sum, dollarBooks)).toEqual([
      { currency: Currency.Ils, total: 0, opening: -350, closing: -350 },
    ]);
  });

  it('has the movement alone when opening balances were not asked for', async () => {
    expect(await foreignOf(usd('bank', -10))).toEqual([
      { currency: Currency.Usd, total: -10, opening: null, closing: null },
    ]);
  });
});

/*
 * An account is a profit and loss one by the sort code it had in the report year, as on the yearly
 * ledger. `customer` holds -400 from 2024 and did not move in 2025.
 */
describe('businessTransactionsSumFromLedgerRecords by the sort codes of the report year', () => {
  const trialBalance = (fromDate: string, toDate: string) => ({
    fromDate,
    toDate,
    includeOpeningBalances: true,
  });
  const wasExpenseUntil2025 = [hadSortCode('customer', 2025, 940)];

  it('closes an account that was a profit and loss one in that year', async () => {
    const { byId, priorYearsResult } = await run(
      trialBalance('2025-01-01', '2025-12-31'),
      null,
      ['owner'],
      wasExpenseUntil2025,
    );

    expect(byId.customer).toBeUndefined();
    expect(priorYearsResult?.raw).toBe(400);
  });

  it('carries it forward from the year it became a balance sheet account', async () => {
    const { byId, priorYearsResult } = await run(
      trialBalance('2026-01-01', '2026-12-31'),
      null,
      ['owner'],
      wasExpenseUntil2025,
    );

    expect(byId.customer.openingBalance).toBe(-400);
    // 800 of 2024 and 400 of 2025
    expect(priorYearsResult?.raw).toBe(1200);
  });

  it('transfers the income of the accounts that were profit and loss ones in that year', async () => {
    const { byId, periodResult } = await run(
      { ...trialBalance('2025-01-01', '2025-12-31'), afterIncomeTransfer: true },
      'retained',
      ['owner'],
      [hadSortCode('expense', 2025, 120)],
    );

    expect(closing(byId.revenue)).toBe(0);
    // a balance sheet account then: 200 of 2024 and 100 of 2025
    expect(closing(byId.expense)).toBe(-300);
    expect(periodResult?.raw).toBe(500);
  });

  it('uses the retained earnings account by what it was in that year', async () => {
    const history = [hadSortCode('retained', 2025, 940)];
    const year2025 = trialBalance('2025-01-01', '2025-12-31');
    const year2026 = trialBalance('2026-01-01', '2026-12-31');

    expect((await run(year2025, 'retained', ['owner'], history)).retainedEarningsAccount).toBeNull();
    expect((await run(year2026, 'retained', ['owner'], history)).retainedEarningsAccount?.id).toBe(
      'retained',
    );
  });

  it('goes by the year the period ends in', async () => {
    const { byId } = await run(
      trialBalance('2025-01-01', '2026-12-31'),
      null,
      ['owner'],
      wasExpenseUntil2025,
    );

    expect(byId.customer.openingBalance).toBe(-400);
  });
});

/*
 * The opening balance of an account card (businessTransactionsFromLedgerRecords.openingBalance).
 * Balances before a date, as the SQL gives them: credit minus debit of the records dated strictly
 * before it.
 */
describe('account card opening balance', () => {
  const balancesBefore = (beforeDate: string) => {
    const sums = new Map<string, number>();
    for (const r of RECORDS.filter(r => r.invoice_date < beforeDate)) {
      sums.set(r.credit_entity1!, (sums.get(r.credit_entity1!) ?? 0) + Number(r.credit_local_amount1));
      sums.set(r.debit_entity1!, (sums.get(r.debit_entity1!) ?? 0) - Number(r.debit_local_amount1));
    }
    return Array.from(sums, ([entity_id, sum]) => ({ entity_id, sum: String(sum) }));
  };

  async function card(
    filters: Record<string, unknown>,
    options: {
      readScope?: string[];
      retained?: string | null;
      failing?: boolean;
      history?: EntityHistoryRow[];
    } = {},
  ) {
    const getLedgerBalancesBeforeDate = vi.fn(async ({ beforeDate }: { beforeDate: string }) => {
      if (options.failing) {
        throw new Error('no connection');
      }
      return balancesBefore(beforeDate);
    });
    const providers = new Map<unknown, unknown>([
      [ClassificationHistoryProvider, timelineMock(options.history ?? [])],
      [ScopeProvider, scopeMock(options.retained ?? null, options.readScope ?? ['owner'])],
      [
        AdminContextProvider,
        {
          getVerifiedAdminContext: async () => ({
            ownerId: 'owner',
            defaultLocalCurrency: Currency.Ils,
            general: {
              taxCategories: { retainedEarningsTaxCategoryId: options.retained ?? null },
            },
          }),
        },
      ],
      [
        LedgerProvider,
        { getLedgerRecordsByEntities: async () => [], getLedgerBalancesBeforeDate },
      ],
      [ChargesProvider, { getChargesByFilters: async () => [] }],
      [
        FinancialEntitiesProvider,
        {
          getFinancialEntityByIdLoader: { loadMany: async () => [] },
          getAllFinancialEntities: async () =>
            Object.entries(SORT_CODES).map(([id, sort_code]) => ({ id, sort_code })),
        },
      ],
    ]);
    const context = { injector: { get: (token: unknown) => providers.get(token) } } as never;
    const resolvers = businessTransactionsResolvers as unknown as {
      Query: {
        businessTransactionsFromLedgerRecords: (
          parent: unknown,
          args: unknown,
          context: unknown,
          info: unknown,
        ) => Promise<object>;
      };
      BusinessTransactionsFromLedgerRecordsSuccessfulResult: {
        openingBalance: (
          parent: object,
          args: unknown,
          context: unknown,
        ) => Promise<{ raw: number } | null> | null;
      };
    };
    const parent = await resolvers.Query.businessTransactionsFromLedgerRecords(
      {},
      { filters },
      context,
      {},
    );
    // nothing is read for the opening balance until the field is asked for
    expect(getLedgerBalancesBeforeDate).not.toHaveBeenCalled();
    const openingBalance =
      await resolvers.BusinessTransactionsFromLedgerRecordsSuccessfulResult.openingBalance(
        parent,
        {},
        context,
      );
    return { openingBalance, getLedgerBalancesBeforeDate };
  }

  const from = (accountId: string, fromDate: string) => ({ businessIDs: [accountId], fromDate });

  it('opens a balance sheet account at its balance before the from date', async () => {
    expect((await card(from('bank', '2025-01-01'))).openingBalance?.raw).toBe(-400);
    expect((await card(from('bank', '2025-03-01'))).openingBalance?.raw).toBe(-900);
  });

  it('opens an income account at zero on 1 January and at the year so far mid-year', async () => {
    expect((await card(from('revenue', '2025-01-01'))).openingBalance?.raw).toBe(0);
    expect((await card(from('revenue', '2025-03-01'))).openingBalance?.raw).toBe(500);
  });

  it("opens the retained earnings account with the earlier years' result", async () => {
    const options = { retained: 'retained' };
    expect((await card(from('retained', '2025-01-01'), options)).openingBalance?.raw).toBe(800);
    expect((await card(from('retained', '2025-03-01'), options)).openingBalance?.raw).toBe(800);
    // not set: the account opens at its own balance alone
    expect((await card(from('retained', '2025-01-01'))).openingBalance?.raw).toBe(0);
  });

  it('goes by the sort code of the report year, as the row of the trial balance does', async () => {
    const history = [hadSortCode('customer', 2025, 940)];
    const opening = async (fromDate: string, toDate: string) =>
      (await card({ ...from('customer', fromDate), toDate }, { history })).openingBalance?.raw;

    expect(await opening('2025-01-01', '2025-12-31')).toBe(0);
    expect(await opening('2026-01-01', '2026-12-31')).toBe(-400);
  });

  it('has none without a from date, or with more than one account', async () => {
    expect((await card({ businessIDs: ['bank'] })).openingBalance).toBeNull();
    expect(
      (await card({ businessIDs: ['bank', 'customer'], fromDate: '2025-01-01' })).openingBalance,
    ).toBeNull();
  });

  it('has none when the movements cover several businesses', async () => {
    const several = { readScope: ['owner', 'another-owner'] };
    // no owner named: the movements are those of every business the caller can read
    const unnamed = await card(from('bank', '2025-01-01'), several);
    expect(unnamed.openingBalance).toBeNull();
    expect(unnamed.getLedgerBalancesBeforeDate).not.toHaveBeenCalled();
    // two owners named
    expect(
      (await card({ ...from('bank', '2025-01-01'), ownerIds: ['owner', 'another-owner'] }, several))
        .openingBalance,
    ).toBeNull();
    // one owner named: the opening balance is that business's
    const named = await card({ ...from('bank', '2025-01-01'), ownerIds: ['owner'] }, several);
    expect(named.openingBalance?.raw).toBe(-400);
    expect(named.getLedgerBalancesBeforeDate).toHaveBeenCalledWith({
      beforeDate: '2025-01-01',
      ownerId: 'owner',
    });
  });

  it('is null, and the card still answers, when it cannot be computed', async () => {
    const { openingBalance } = await card(from('bank', '2025-01-01'), { failing: true });
    expect(openingBalance).toBeNull();
  });
});
