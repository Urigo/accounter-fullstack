import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type {
  RawBusinessTransactionsSum,
  TimelessDateString,
} from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { AdminBusinessesProvider } from '../../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../../ledger/types.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import { accountsForUniformFormat, toDebitPositiveBalance } from '../uniform-format.helper.js';

/*
 * The uniform format export's account records (B110).
 *
 * - An opening balance (field 1414, and 1422 for the foreign currency) is written with a debit
 *   balance positive and a credit balance negative, while the ledger sums are credit minus debit.
 * - Opening balances follow the year-end trial balance: a balance sheet account opens at its
 *   balance from before the period, a profit and loss account (sort codes 800 to 999) opens at
 *   zero, and the result of the earlier years opens on the retained earnings account that the
 *   admin context names.
 */

const SORT_CODES: Record<string, number> = {
  bank: 100,
  settled: 200,
  foreignSupplier: 210,
  loan: 300,
  retained: 760,
  revenue: 800,
  expense: 940,
};

let recordCount = 0;
function record(
  date: string,
  credit: string,
  debit: string,
  amount: number,
  foreign?: { currency: string; amount: number },
): IGetLedgerRecordsByChargesIdsResult {
  recordCount += 1;
  return {
    id: `record-${recordCount}`,
    charge_id: `charge-${recordCount}`,
    owner_id: 'owner',
    credit_entity1: credit,
    credit_entity2: null,
    credit_local_amount1: String(amount),
    credit_local_amount2: null,
    credit_foreign_amount1: foreign ? String(foreign.amount) : null,
    credit_foreign_amount2: null,
    debit_entity1: debit,
    debit_entity2: null,
    debit_local_amount1: String(amount),
    debit_local_amount2: null,
    debit_foreign_amount1: foreign ? String(foreign.amount) : null,
    debit_foreign_amount2: null,
    currency: foreign?.currency ?? 'ILS',
    invoice_date: date,
    value_date: date,
    description: null,
    reference1: null,
  } as unknown as IGetLedgerRecordsByChargesIdsResult;
}

const RECORDS: IGetLedgerRecordsByChargesIdsResult[] = [
  // 2023, the first year of the books
  record('2023-03-01', 'revenue', 'bank', 1000),
  record('2023-09-01', 'bank', 'expense', 300),
  // 2024
  record('2024-02-01', 'loan', 'bank', 400),
  record('2024-03-01', 'settled', 'bank', 100),
  record('2024-04-01', 'bank', 'settled', 100),
  record('2024-05-01', 'foreignSupplier', 'bank', 370, { currency: 'USD', amount: 100 }),
  record('2024-06-01', 'revenue', 'bank', 500),
  record('2024-09-01', 'bank', 'expense', 200),
  // a dividend, booked against retained earnings
  record('2024-12-01', 'bank', 'retained', 50),
  // 2025, the period
  record('2025-02-01', 'bank', 'loan', 150),
  record('2025-03-01', 'revenue', 'bank', 250),
  record('2025-06-01', 'settled', 'bank', 70),
  record('2025-08-01', 'bank', 'expense', 80),
  // after the period
  record('2026-01-10', 'loan', 'bank', 999),
];

function makeContext(retainedEarningsTaxCategoryId: string | null = 'retained') {
  const entities = Object.entries(SORT_CODES).map(([id, sort_code]) => ({
    id,
    name: `Account ${id}`,
    sort_code,
    type: 'tax_category',
  }));
  const providers = new Map<unknown, unknown>([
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
        getAllFinancialEntities: async () => entities,
        getFinancialEntityByIdLoader: {
          loadMany: async (ids: string[]) => ids.map(id => entities.find(e => e.id === id)),
        },
      },
    ],
    [
      AdminBusinessesProvider,
      {
        getAdminBusinessByIdLoader: {
          load: async (id: string) => ({ id, name: 'Example Ltd', vat_number: '123456789' }),
        },
      },
    ],
    [
      SortCodesProvider,
      {
        getSortCodesByOwnerIdLoader: {
          load: async () =>
            Object.values(SORT_CODES).map(key => ({ key, name: `Sort code ${key}` })),
        },
      },
    ],
    [BusinessesProvider, { getBusinessByIdLoader: { loadMany: async () => [] } }],
  ]);
  return { injector: { get: (token: unknown) => providers.get(token) } } as never;
}

type Period = { fromDate: TimelessDateString; toDate: TimelessDateString };
const YEAR: Period = { fromDate: '2025-01-01', toDate: '2025-12-31' };
const SECOND_HALF: Period = { fromDate: '2025-07-01', toDate: '2025-12-31' };
const FIRST_YEAR: Period = { fromDate: '2023-01-01', toDate: '2023-12-31' };

async function accountsById(period: Period = YEAR, retainedEarningsTaxCategoryId?: string | null) {
  const accounts = await accountsForUniformFormat(
    makeContext(retainedEarningsTaxCategoryId),
    {} as never,
    period.fromDate,
    period.toDate,
  );
  return Object.fromEntries(accounts.map(account => [account.id, account]));
}

const openings = (accounts: Record<string, { accountOpeningBalance: number }>) =>
  Object.fromEntries(
    Object.entries(accounts).map(([id, account]) => [id, account.accountOpeningBalance]),
  );

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** The year-end trial balance of the period, debit positive */
async function trialBalance(period: Period) {
  const result = await businessTransactionsSumFromLedgerRecords!(
    {},
    { filters: { ownerIds: ['owner'], ...period, includeOpeningBalances: true } },
    makeContext(),
    {} as never,
  );
  if (!('businessTransactionsSum' in result)) {
    throw new Error('expected a successful result');
  }
  const accounts = Object.fromEntries(
    (result.businessTransactionsSum as RawBusinessTransactionsSum[]).map(account => [
      account.businessId,
      {
        opening: toDebitPositiveBalance(account.openingBalance ?? 0),
        closing: toDebitPositiveBalance((account.openingBalance ?? 0) + account.ILS.total),
      },
    ]),
  );
  return {
    accounts,
    priorYearsResult: toDebitPositiveBalance(result.priorYearsResult?.raw ?? 0),
  };
}

describe('toDebitPositiveBalance', () => {
  it('turns credit minus debit into debit minus credit', () => {
    expect(toDebitPositiveBalance(-400)).toBe(400);
    expect(toDebitPositiveBalance(400)).toBe(-400);
  });

  it('keeps zero a plain zero', () => {
    expect(Object.is(toDebitPositiveBalance(0), 0)).toBe(true);
    expect(Object.is(toDebitPositiveBalance(-0), 0)).toBe(true);
  });
});

describe('accountsForUniformFormat: the sign of an opening balance', () => {
  it('opens an account with a debit balance at a positive amount', async () => {
    const { bank } = await accountsById();
    expect(bank.accountOpeningBalance).toBe(1720);
  });

  it('opens an account with a credit balance at a negative amount', async () => {
    const { loan, foreignSupplier } = await accountsById();
    expect(loan.accountOpeningBalance).toBe(-400);
    expect(foreignSupplier.accountOpeningBalance).toBe(-370);
  });

  it('opens an account with no balance before the period at zero', async () => {
    const { settled } = await accountsById();
    expect(Object.is(settled.accountOpeningBalance, 0)).toBe(true);
  });

  it('gives the foreign currency opening balance the same sign as the local one', async () => {
    const { bank, foreignSupplier, loan } = await accountsById();
    expect(bank.openingBalanceForeignCurrency).toBe(100);
    expect(bank.foreignCurrencyCode).toBe('USD');
    expect(foreignSupplier.openingBalanceForeignCurrency).toBe(-100);
    expect(foreignSupplier.foreignCurrencyCode).toBe('USD');
    expect(loan.openingBalanceForeignCurrency).toBeUndefined();
  });

  it('leaves the totals of the period as positive sums of each side', async () => {
    const { bank, loan, settled } = await accountsById();
    expect([bank.totalDebits, bank.totalCredits]).toEqual([320, 230]);
    expect([loan.totalDebits, loan.totalCredits]).toEqual([150, undefined]);
    expect([settled.totalDebits, settled.totalCredits]).toEqual([undefined, 70]);
  });
});

describe('accountsForUniformFormat: a year, from 1 January', () => {
  it('opens every profit and loss account at zero', async () => {
    const { revenue, expense } = await accountsById();
    expect(Object.is(revenue.accountOpeningBalance, 0)).toBe(true);
    expect(Object.is(expense.accountOpeningBalance, 0)).toBe(true);
    expect([revenue.totalDebits, revenue.totalCredits]).toEqual([undefined, 250]);
    expect([expense.totalDebits, expense.totalCredits]).toEqual([80, undefined]);
  });

  it('opens the retained earnings account at its own balance plus the result of the earlier years', async () => {
    const { retained } = await accountsById();
    // a dividend of 50 in debit, and a profit of 1500 - 500 from 2023 and 2024 in credit
    expect(retained.accountOpeningBalance).toBe(50 - 1000);
    expect([retained.totalDebits, retained.totalCredits]).toEqual([undefined, undefined]);
  });

  it('has opening balances that add up to zero', async () => {
    const accounts = await accountsById();
    expect(sum(Object.values(openings(accounts)))).toBeCloseTo(0);
  });

  it('agrees with the year-end trial balance on every account, opening and closing', async () => {
    const accounts = await accountsById();
    const expected = await trialBalance(YEAR);

    expect(Object.keys(accounts).sort()).toEqual(Object.keys(SORT_CODES).sort());
    for (const account of Object.values(accounts)) {
      // on the trial balance the earlier years' result is a line of its own
      const carried = account.id === 'retained' ? expected.priorYearsResult : 0;
      const row = expected.accounts[account.id];
      expect(account.accountOpeningBalance, account.id).toBeCloseTo(row.opening + carried);
      expect(
        account.accountOpeningBalance + (account.totalDebits ?? 0) - (account.totalCredits ?? 0),
        account.id,
      ).toBeCloseTo(row.closing + carried);
    }
  });

  it('needs no retained earnings account in the first year of the books', async () => {
    const accounts = await accountsById(FIRST_YEAR, null);
    expect(openings(accounts)).toEqual({ bank: 0, revenue: 0, expense: 0 });
  });
});

describe('accountsForUniformFormat: a period that starts after 1 January', () => {
  it('opens a profit and loss account at what it accumulated since 1 January', async () => {
    const { revenue, expense } = await accountsById(SECOND_HALF);
    expect(revenue.accountOpeningBalance).toBe(-250);
    expect(Object.is(expense.accountOpeningBalance, 0)).toBe(true);
  });

  it('keeps only the years before that one on the retained earnings account', async () => {
    const { retained } = await accountsById(SECOND_HALF);
    expect(retained.accountOpeningBalance).toBe(50 - 1000);
  });

  it('has opening balances that add up to zero', async () => {
    const accounts = await accountsById(SECOND_HALF);
    expect(openings(accounts)).toEqual({
      bank: 1890,
      loan: -250,
      settled: -70,
      foreignSupplier: -370,
      retained: -950,
      revenue: -250,
      expense: 0,
    });
    expect(sum(Object.values(openings(accounts)))).toBeCloseTo(0);
  });

  it('closes every account where the full year does', async () => {
    const closing = (accounts: Awaited<ReturnType<typeof accountsById>>) =>
      Object.fromEntries(
        Object.values(accounts).map(account => [
          account.id,
          account.accountOpeningBalance + (account.totalDebits ?? 0) - (account.totalCredits ?? 0),
        ]),
      );
    expect(closing(await accountsById(SECOND_HALF))).toEqual(closing(await accountsById(YEAR)));
  });
});

describe('accountsForUniformFormat: the retained earnings setting', () => {
  it('stops when the earlier years have a result and no account is set', async () => {
    await expect(accountsById(YEAR, null)).rejects.toThrow(
      /no retained earnings account is set to carry it/,
    );
  });

  it('stops when the account set has a profit and loss sort code', async () => {
    await expect(accountsById(YEAR, 'revenue')).rejects.toThrow(
      /has a profit and loss sort code \(800 to 999\)/,
    );
  });
});
