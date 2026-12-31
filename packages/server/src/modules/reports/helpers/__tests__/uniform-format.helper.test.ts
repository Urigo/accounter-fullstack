import { GraphQLError } from 'graphql';
import { describe, expect, it } from 'vitest';
import { generateUniformFormatReport } from '@accounter/shaam-uniform-format-generator';
import { Currency } from '../../../../shared/enums.js';
import type {
  RawBusinessTransactionsSum,
  TimelessDateString,
} from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../../auth/providers/scope.provider.js';
import {
  ClassificationTimeline,
  type EntityHistoryRow,
} from '../../../financial-entities/helpers/classification-history.helper.js';
import { AdminBusinessesProvider } from '../../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../../ledger/types.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import {
  accountsForUniformFormat,
  journalEntriesForUniformFormat,
  listForMessage,
  reconcileUniformFormat,
  toDebitPositiveBalance,
  UNIFORM_FORMAT_NOT_BALANCED,
  uniformFormatRefusedError,
} from '../uniform-format.helper.js';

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

/** Accounts that only the journal line tests use */
const MORE_SORT_CODES: Record<string, number> = {
  customer: 110,
  supplier: 220,
  vat: 400,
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

/** What each read of the ledger by dates was asked for */
const ledgerReads: Record<string, unknown>[] = [];

function makeContext(
  retainedEarningsTaxCategoryId: string | null = 'retained',
  records: IGetLedgerRecordsByChargesIdsResult[] = RECORDS,
  history: EntityHistoryRow[] = [],
) {
  const allSortCodes = { ...SORT_CODES, ...MORE_SORT_CODES };
  const entities = Object.entries(allSortCodes).map(([id, sort_code]) => ({
    id,
    name: `Account ${id}`,
    sort_code,
    type: 'tax_category',
  }));
  const settings: Record<string, unknown> = {
    defaultLocalCurrency: Currency.Ils,
    general: { taxCategories: { retainedEarningsTaxCategoryId } },
  };
  const providers = new Map<unknown, unknown>([
    [ClassificationHistoryProvider, { getTimeline: async () => new ClassificationTimeline(history) }],
    [
      ScopeProvider,
      {
        getReadScope: async () => ['owner'],
        getBusinessPreference: async (businessId: string, key: string) =>
          businessId === 'owner' ? settings[key] : null,
      },
    ],
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({ ownerId: 'owner', ...settings }),
      },
    ],
    [
      LedgerProvider,
      {
        // the records in the date range, as the SQL query filters them by invoice date
        getLedgerRecordsByEntities: async ({
          fromDate,
          toDate,
          ...rest
        }: {
          fromDate?: string | null;
          toDate?: string | null;
        }) => {
          ledgerReads.push({ fromDate, toDate, ...rest });
          return records.filter(
            r => (!fromDate || r.invoice_date >= fromDate) && (!toDate || r.invoice_date <= toDate),
          );
        },
        // the whole ledger of a charge, whatever its dates
        getLedgerRecordsByChargesIdLoader: {
          loadMany: async (chargeIds: string[]) =>
            chargeIds.map(chargeId => records.filter(r => r.charge_id === chargeId)),
        },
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
            Object.values(allSortCodes).map(key => ({ key, name: `Sort code ${key}` })),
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
  const { accounts } = await accountsForUniformFormat(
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
async function trialBalance(period: Period, history: EntityHistoryRow[] = []) {
  const result = await businessTransactionsSumFromLedgerRecords!(
    {},
    { filters: { ownerIds: ['owner'], ...period, includeOpeningBalances: true } },
    makeContext('retained', RECORDS, history),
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
      // on the trial balance too the earlier years' result is on the retained earnings account
      const row = expected.accounts[account.id];
      expect(account.accountOpeningBalance, account.id).toBeCloseTo(row.opening);
      expect(
        account.accountOpeningBalance + (account.totalDebits ?? 0) - (account.totalCredits ?? 0),
        account.id,
      ).toBeCloseTo(row.closing);
    }
  });

  it('needs no retained earnings account in the first year of the books', async () => {
    const accounts = await accountsById(FIRST_YEAR, null);
    expect(openings(accounts)).toEqual({ bank: 0, revenue: 0, expense: 0 });
  });
});

describe('accountsForUniformFormat: an account that moved to another sort code', () => {
  // an expense account until the end of 2025, and the loan account it is today since
  const history: EntityHistoryRow[] = [
    {
      financial_entity_id: 'loan',
      field: 'SORT_CODE',
      until_year: 2025,
      int_value: 940,
      bool_value: null,
    },
  ];
  const NEXT_YEAR: Period = { fromDate: '2026-01-01', toDate: '2026-12-31' };

  async function accountsOf(period: Period) {
    const { accounts, problems } = await accountsForUniformFormat(
      makeContext('retained', RECORDS, history),
      {} as never,
      period.fromDate,
      period.toDate,
    );
    expect(problems).toEqual([]);
    return Object.fromEntries(accounts.map(account => [account.id, account]));
  }

  it('has the sort code of the year of the period, and opens by it', async () => {
    const { loan, retained } = await accountsOf(YEAR);
    expect(loan.sortCode.key).toBe('940');
    expect(Object.is(loan.accountOpeningBalance, 0)).toBe(true);
    // the 400 it held is part of the earlier years' result
    expect(retained.accountOpeningBalance).toBe(50 - 1000 - 400);

    const next = await accountsOf(NEXT_YEAR);
    expect(next.loan.sortCode.key).toBe('300');
    expect(next.loan.accountOpeningBalance).toBe(-250);
  });

  it('agrees with the year-end trial balance in both years', async () => {
    for (const period of [YEAR, NEXT_YEAR]) {
      const accounts = await accountsOf(period);
      const expected = await trialBalance(period, history);
      for (const [id, { opening }] of Object.entries(expected.accounts)) {
        expect(accounts[id].accountOpeningBalance, id).toBeCloseTo(opening);
      }
      expect(sum(Object.values(openings(accounts)))).toBeCloseTo(0);
    }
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
  const problemsWith = async (retainedEarningsTaxCategoryId: string | null) =>
    (
      await accountsForUniformFormat(
        makeContext(retainedEarningsTaxCategoryId),
        {} as never,
        YEAR.fromDate,
        YEAR.toDate,
      )
    ).problems;

  it('is a problem when the earlier years have a result and no account is set', async () => {
    expect(await problemsWith(null)).toEqual([
      expect.stringMatching(/no retained earnings account is set to carry it/),
    ]);
  });

  it('is a problem when the account set has a profit and loss sort code', async () => {
    expect(await problemsWith('revenue')).toEqual([
      expect.stringMatching(/has a profit and loss sort code \(800 to 999\)/),
    ]);
  });

  it('is no problem when the account is set', async () => {
    expect(await problemsWith('retained')).toEqual([]);
  });
});

/*
 * The uniform format export's journal lines (B100).
 *
 * - A ledger record has up to two credit accounts and two debit accounts, each with its own
 *   amount. Each one that names an account and carries an amount is a line, and the amount of the
 *   line (field 1368) is its own, so the lines of a record balance and the lines of an account add
 *   up to its totals (B110 fields 1415 and 1416).
 * - A negative amount keeps its sign: it reduces the total of its side.
 * - The lines and the accounts are cut by the same date, the invoice date.
 */

type Slot = [account: string, amount: number | null];
let splitCount = 0;
function splitRecord(
  sides: { credit: Slot[]; debit: Slot[] },
  dates: { invoice: string; value?: string } = { invoice: '2025-03-01' },
): IGetLedgerRecordsByChargesIdsResult {
  splitCount += 1;
  const [credit1, credit2] = sides.credit;
  const [debit1, debit2] = sides.debit;
  const amount = (slot?: Slot) => (slot?.[1] == null ? null : String(slot[1]));
  return {
    id: `00000000-0000-4000-8000-${String(splitCount).padStart(12, '0')}`,
    charge_id: `charge-${splitCount}`,
    owner_id: 'owner',
    credit_entity1: credit1?.[0] ?? null,
    credit_entity2: credit2?.[0] ?? null,
    credit_local_amount1: amount(credit1),
    credit_local_amount2: amount(credit2),
    credit_foreign_amount1: null,
    credit_foreign_amount2: null,
    debit_entity1: debit1?.[0] ?? null,
    debit_entity2: debit2?.[0] ?? null,
    debit_local_amount1: amount(debit1),
    debit_local_amount2: amount(debit2),
    debit_foreign_amount1: null,
    debit_foreign_amount2: null,
    currency: 'ILS',
    invoice_date: dates.invoice,
    value_date: dates.value ?? dates.invoice,
    created_at: new Date('2025-06-01T10:00:00Z'),
    description: null,
    reference1: null,
  } as unknown as IGetLedgerRecordsByChargesIdsResult;
}

/** A supplier invoice of 117: an expense of 100 and VAT of 17 */
const supplierInvoice = () =>
  splitRecord({
    credit: [['supplier', 117]],
    debit: [
      ['expense', 100],
      ['vat', 17],
    ],
  });

/** A customer invoice of 234: revenue of 200 and VAT of 34 */
const customerInvoice = () =>
  splitRecord({
    credit: [
      ['revenue', 200],
      ['vat', 34],
    ],
    debit: [['customer', 234]],
  });

async function exportOf(records: IGetLedgerRecordsByChargesIdsResult[], period: Period = YEAR) {
  const context = makeContext('retained', records);
  const { injector } = context as { injector: never };
  const [journal, { accounts: ledgerAccounts }] = await Promise.all([
    journalEntriesForUniformFormat(injector, period.fromDate, period.toDate),
    accountsForUniformFormat(context, {} as never, period.fromDate, period.toDate),
  ]);
  const reconciled = await reconcileUniformFormat(injector, journal, ledgerAccounts);
  return { injector, journal, ...journal, ledgerAccounts, ...reconciled };
}

/** The amount of a fixed-width monetary field: a sign and 14 digits, the last two agorot */
const monetary = (field: string) => Number(field) / 100;

/** The export as the file holds it: the B100 lines and the B110 totals, read back by position */
async function fileOf(records: IGetLedgerRecordsByChargesIdsResult[], period: Period = YEAR) {
  const { journalEntries, accounts } = await exportOf(records, period);
  const report = generateUniformFormatReport(
    {
      business: {
        businessId: 'owner',
        name: 'Example Ltd',
        taxId: '123456782',
        reportingPeriod: { startDate: period.fromDate, endDate: period.toDate },
      },
      documents: [],
      inventory: [],
      accounts,
      journalEntries,
    },
    { fileNameBase: '', validationMode: 'collect-all' },
  );
  const rows = report.dataText.split('\r\n');
  const lines = rows
    .filter(row => row.startsWith('B100'))
    .map(row => ({
      transaction: row.slice(22, 32),
      line: Number(row.slice(32, 37)),
      valueDate: row.slice(164, 172),
      account: row.slice(172, 187).trim(),
      counterAccount: row.slice(187, 202).trim(),
      side: row.slice(202, 203) === '1' ? ('debit' as const) : ('credit' as const),
      // field 1368, as written
      amountField: row.slice(206, 221),
      amount: monetary(row.slice(206, 221)),
      matchingField: row.slice(248, 258),
    }));
  const totals = Object.fromEntries(
    rows
      .filter(row => row.startsWith('B110'))
      .map(row => [
        row.slice(22, 37).trim(),
        // fields 1415 and 1416
        { debit: monetary(row.slice(292, 307)), credit: monetary(row.slice(307, 322)) },
      ]),
  );
  return { lines, totals };
}

const linesOf = (lines: Awaited<ReturnType<typeof fileOf>>['lines']) =>
  lines.map(({ account, side, amount }) => ({ account, side, amount }));

/**
 * The lines of each account added up by side, to compare with the account totals. An account of
 * the file that has no line counts as zero on both sides.
 */
function lineTotals({ lines, totals }: Awaited<ReturnType<typeof fileOf>>) {
  const result: Record<string, { debit: number; credit: number }> = Object.fromEntries(
    Object.keys(totals).map(account => [account, { debit: 0, credit: 0 }]),
  );
  for (const line of lines) {
    result[line.account] ??= { debit: 0, credit: 0 };
    result[line.account][line.side] += line.amount;
  }
  return result;
}

describe('journalEntriesForUniformFormat: the amount of a line', () => {
  it('gives each of two debit accounts its own amount', async () => {
    const { lines } = await fileOf([supplierInvoice()]);
    expect(linesOf(lines)).toEqual([
      { account: 'supplier', side: 'credit', amount: 117 },
      { account: 'expense', side: 'debit', amount: 100 },
      { account: 'vat', side: 'debit', amount: 17 },
    ]);
  });

  it('gives each of two credit accounts its own amount', async () => {
    const { lines } = await fileOf([customerInvoice()]);
    expect(linesOf(lines)).toEqual([
      { account: 'revenue', side: 'credit', amount: 200 },
      { account: 'vat', side: 'credit', amount: 34 },
      { account: 'customer', side: 'debit', amount: 234 },
    ]);
  });

  it('numbers the lines of a charge from 1 under one transaction number', async () => {
    const { lines } = await fileOf([supplierInvoice()]);
    expect(lines.map(line => line.line)).toEqual([1, 2, 3]);
    expect(new Set(lines.map(line => line.transaction)).size).toBe(1);
  });

  it('writes lines whose debits equal their credits in every transaction', async () => {
    const { lines } = await fileOf([supplierInvoice(), customerInvoice()]);
    const byTransaction = Object.groupBy(lines, line => line.transaction);
    for (const transactionLines of Object.values(byTransaction)) {
      const side = (name: 'debit' | 'credit') =>
        sum(transactionLines!.filter(line => line.side === name).map(line => line.amount));
      expect(side('debit')).toBe(side('credit'));
    }
  });

  it('writes lines that add up to the totals of every account', async () => {
    const { lines, totals } = await fileOf([
      supplierInvoice(),
      customerInvoice(),
      splitRecord({ credit: [['customer', 234]], debit: [['bank', 234]] }),
    ]);
    expect(lineTotals({ lines, totals })).toEqual(totals);
    expect(totals.vat).toEqual({ debit: 17, credit: 34 });
  });
});

describe('journalEntriesForUniformFormat: the second credit account', () => {
  it('writes no line for a second credit account that has no amount', async () => {
    const { lines } = await fileOf([
      splitRecord({
        credit: [
          ['customer', 50],
          ['vat', null],
        ],
        debit: [['bank', 50]],
      }),
    ]);
    expect(linesOf(lines)).toEqual([
      { account: 'customer', side: 'credit', amount: 50 },
      { account: 'bank', side: 'debit', amount: 50 },
    ]);
  });

  it('writes the line of a second credit account when the first slot is empty', async () => {
    const record = splitRecord({ credit: [], debit: [['bank', 70]] });
    record.credit_entity2 = 'customer';
    record.credit_local_amount2 = '70';
    const { lines, totals } = await fileOf([record]);
    expect(linesOf(lines)).toEqual([
      { account: 'customer', side: 'credit', amount: 70 },
      { account: 'bank', side: 'debit', amount: 70 },
    ]);
    // the debit line names the account that was credited
    expect(lines[1].counterAccount).toBe('customer');
    expect(lineTotals({ lines, totals })).toEqual(totals);
  });
});

describe('journalEntriesForUniformFormat: a negative amount', () => {
  // a supplier invoice booked in reverse, with negative amounts on its usual sides
  const reversedInvoice = () =>
    splitRecord({
      credit: [['supplier', -117]],
      debit: [
        ['expense', -100],
        ['vat', -17],
      ],
    });

  it('keeps its sign on its own side', async () => {
    const { lines } = await fileOf([reversedInvoice()]);
    expect(linesOf(lines)).toEqual([
      { account: 'supplier', side: 'credit', amount: -117 },
      { account: 'expense', side: 'debit', amount: -100 },
      { account: 'vat', side: 'debit', amount: -17 },
    ]);
    expect(lines[1].amountField).toBe('-00000000010000');
  });

  it('reduces the total of its side, as the account totals count it', async () => {
    const { lines, totals } = await fileOf([supplierInvoice(), supplierInvoice(), reversedInvoice()]);
    expect(lineTotals({ lines, totals })).toEqual(totals);
    expect(totals.expense).toEqual({ debit: 100, credit: 0 });
  });
});

describe('uniform format export: transaction numbers and line numbers', () => {
  /** A record of a charge, both named by the test */
  const recordOf = (
    chargeId: string,
    recordId: string,
    invoice: string,
    credit: Slot[],
    debit: Slot[],
  ) => ({
    ...splitRecord({ credit, debit }, { invoice }),
    id: recordId,
    charge_id: chargeId,
  });
  const numbersOf = ({ lines }: Awaited<ReturnType<typeof fileOf>>) =>
    lines.map(({ transaction, line, account }) => [Number(transaction), line, account]);

  // charge b comes first by date, and its two records are not next to each other by date
  const books = [
    recordOf('charge-b', 'record-4', '2025-01-10', [['supplier', 117]], [['expense', 117]]),
    recordOf('charge-c', 'record-2', '2025-02-01', [['revenue', 50]], [['customer', 50]]),
    // one side in each record: only the charge as a whole balances
    recordOf('charge-a', 'record-3', '2025-02-01', [['bank', 90]], []),
    recordOf('charge-a', 'record-5', '2025-02-01', [], [['settled', 90]]),
    recordOf('charge-b', 'record-1', '2025-03-01', [['bank', 117]], [['supplier', 117]]),
  ];
  const expected = [
    [1, 1, 'supplier'],
    [1, 2, 'expense'],
    [1, 3, 'bank'],
    [1, 4, 'supplier'],
    // charges that start on the same day follow their ids, not the ids of their records
    [2, 1, 'bank'],
    [2, 2, 'settled'],
    [3, 1, 'revenue'],
    [3, 2, 'customer'],
  ];

  it('gives the lines of a charge one number and counts them across its records', async () => {
    expect(numbersOf(await fileOf(books))).toEqual(expected);
  });

  it('writes the same file whatever order the records come in', async () => {
    const inOrder = await fileOf(books);
    expect(await fileOf(books.toReversed())).toEqual(inOrder);
    expect(await fileOf([...books.slice(2), ...books.slice(0, 2)])).toEqual(inOrder);
  });

  it('puts the rounding difference on the same line whatever order the records come in', async () => {
    // credit 10.00 + 10.00 against debit 5.01 + 5.01 + 10.00: three lines of 10.00, one in each
    // record, and the first of them takes the difference
    const charge = [
      recordOf('charge-a', 'record-1', '2025-02-01', [['supplier', 10.004]], [['expense', 5.006]]),
      recordOf('charge-a', 'record-2', '2025-02-01', [['customer', 10.004]], [['vat', 5.006]]),
      recordOf('charge-a', 'record-3', '2025-02-01', [], [['bank', 9.996]]),
    ];
    const inOrder = await fileOf(charge);
    expect(inOrder.lines[0]).toMatchObject({ account: 'supplier', amount: 10.02 });
    expect(await fileOf(charge.toReversed())).toEqual(inOrder);
  });

  it('keeps two charges apart when the digits of their record ids are the same, or none', async () => {
    const oneLine = (chargeId: string, recordId: string) =>
      recordOf(chargeId, recordId, '2025-02-01', [['supplier', 10]], [['expense', 10]]);
    const file = await fileOf([
      oneLine('charge-a', 'aaaaaaaa-1234567890'),
      oneLine('charge-b', 'bbbbbbbb-1234567890'),
      oneLine('charge-c', 'cccccccc-0000000000'),
      oneLine('charge-d', 'dddddddd'),
    ]);
    expect(file.lines.map(line => line.transaction)).toEqual([
      '0000000001',
      '0000000001',
      '0000000002',
      '0000000002',
      '0000000003',
      '0000000003',
      '0000000004',
      '0000000004',
    ]);
  });

  it('tells charges made at the same moment apart by the end of their ids', async () => {
    // version 7 ids start with the time they were made: these two share all but their last 12 digits
    const chargeIds = [
      '01900000-0000-7000-8000-0123456789ab',
      '01900000-0000-7000-8000-ba9876543210',
    ];
    const { lines } = await fileOf(
      chargeIds.map((chargeId, index) =>
        recordOf(chargeId, `record-${index}`, '2025-02-01', [['supplier', 10]], [['expense', 10]]),
      ),
    );
    expect(lines.map(line => line.matchingField)).toEqual([
      '23456789ab',
      '23456789ab',
      '9876543210',
      '9876543210',
    ]);
  });

  it('skips no number for a charge or a line that is not written', async () => {
    const file = await fileOf([
      recordOf('charge-a', 'record-1', '2025-01-01', [['supplier', 0.001]], [['expense', 0.001]]),
      // the difference leaves the first credit line at zero, and the next record counts on
      recordOf(
        'charge-b',
        'record-2',
        '2025-01-02',
        [
          ['supplier', 0.006],
          ['customer', 0.006],
        ],
        [],
      ),
      recordOf('charge-b', 'record-3', '2025-01-02', [], [['expense', 0.012]]),
    ]);
    expect(numbersOf(file)).toEqual([
      [1, 1, 'customer'],
      [1, 2, 'expense'],
    ]);
  });

  it('orders charges by their first line that is written, not by their first record', async () => {
    const file = await fileOf([
      recordOf('charge-a', 'record-1', '2025-01-01', [['supplier', 0.001]], [['expense', 0.001]]),
      recordOf('charge-b', 'record-2', '2025-01-20', [['revenue', 50]], [['customer', 50]]),
      recordOf('charge-a', 'record-3', '2025-02-10', [['bank', 90]], [['settled', 90]]),
    ]);
    expect(numbersOf(file)).toEqual([
      [1, 1, 'revenue'],
      [1, 2, 'customer'],
      [2, 1, 'bank'],
      [2, 2, 'settled'],
    ]);
  });

  it('gives a charge the same number in periods that start on the same day', async () => {
    const twoMonths: Period = { fromDate: '2025-01-01', toDate: '2025-02-28' };
    const inYear = new Set(numbersOf(await fileOf(books)).map(row => row.join()));
    const inPart = numbersOf(await fileOf(books, twoMonths)).map(row => row.join());
    expect(inPart).toHaveLength(6);
    expect(inPart.filter(row => !inYear.has(row))).toEqual([]);
  });
});

describe('uniform format export: one cut for the lines and the accounts', () => {
  const invoicedBeforePaidInside = splitRecord(
    { credit: [['supplier', 40]], debit: [['expense', 40]] },
    { invoice: '2024-12-20', value: '2025-01-05' },
  );
  const invoicedInsidePaidAfter = splitRecord(
    { credit: [['supplier', 60]], debit: [['expense', 60]] },
    { invoice: '2025-12-28', value: '2026-01-03' },
  );
  const records = [invoicedBeforePaidInside, invoicedInsidePaidAfter, supplierInvoice()];

  it('includes a record by its invoice date, whatever its value date', async () => {
    const { lines } = await fileOf(records);
    expect(lines.filter(line => line.account === 'expense').map(line => line.amount)).toEqual([
      100, 60,
    ]);
    expect(lines.map(line => line.valueDate)).toContain('20260103');
    expect(lines.map(line => line.valueDate)).not.toContain('20250105');
  });

  it('reads the lines with the query and the arguments the accounts read their period with', async () => {
    const context = makeContext('retained', records);
    const { injector } = context as { injector: never };
    ledgerReads.length = 0;
    await journalEntriesForUniformFormat(injector, YEAR.fromDate, YEAR.toDate);
    const linesRead = [...ledgerReads];
    ledgerReads.length = 0;
    await accountsForUniformFormat(context, {} as never, YEAR.fromDate, YEAR.toDate);

    expect(linesRead).toEqual([{ ownerIds: ['owner'], ...YEAR }]);
    // the accounts also read what came before the period; their read of the period is the same
    expect(ledgerReads.filter(read => read.fromDate === YEAR.fromDate)).toEqual([
      { ...linesRead[0], entityIds: undefined },
    ]);
  });

  it('has nothing to report about the lines and the accounts', async () => {
    const { problems, warnings } = await exportOf(records);
    expect({ problems, warnings }).toEqual({ problems: [], warnings: [] });
  });
});

describe('journalEntriesForUniformFormat: a record that holds one side', () => {
  // The ledger of a charge balances as a whole. A record of it may name an account on one side
  // only, and then carries the same amount on the side that has no account.
  const debitOnly = splitRecord({ credit: [], debit: [['expense', 90]] });
  debitOnly.credit_local_amount1 = '90';
  const creditOnly = splitRecord({ credit: [['bank', 90]], debit: [] });
  creditOnly.debit_local_amount1 = '90';
  creditOnly.charge_id = debitOnly.charge_id;

  it('writes one line for it, on the side that names an account', async () => {
    const { lines } = await fileOf([debitOnly, creditOnly]);
    expect(linesOf(lines)).toEqual([
      { account: 'expense', side: 'debit', amount: 90 },
      { account: 'bank', side: 'credit', amount: 90 },
    ]);
  });

  it('has nothing to report', async () => {
    const { problems, warnings } = await exportOf([debitOnly, creditOnly]);
    expect({ problems, warnings }).toEqual({ problems: [], warnings: [] });
  });
});

describe('uniform format export: whole agorot', () => {
  // the ledger keeps fractions of an agora; the file has room for two decimals
  const fraction = (count: number) =>
    Array.from({ length: count }, () =>
      splitRecord({ credit: [['supplier', 10.004]], debit: [['expense', 10.004]] }),
    );

  it('builds the totals of an account from its lines as written', async () => {
    const { lines, totals } = await fileOf(fraction(100));
    // the ledger adds up to 1000.40; a hundred lines of 10.00 are in the file
    expect(totals.expense).toEqual({ debit: 1000, credit: 0 });
    expect(lineTotals({ lines, totals })).toEqual(totals);
  });

  it('accepts totals that differ from the ledger by the rounding of the lines', async () => {
    const { ledgerAccounts, accounts, problems } = await exportOf(fraction(100));
    const expense = (list: typeof accounts) => list.find(account => account.id === 'expense');
    expect(expense(ledgerAccounts)?.totalDebits).toBeCloseTo(1000.4, 6);
    expect(expense(accounts)?.totalDebits).toBe(1000);
    expect(problems).toEqual([]);
  });

  it('puts the rounding difference of a charge that balances on its largest line', async () => {
    // 100.004 + 17.004 = 117.008: written line by line it would be 117.00 against 117.01
    const { lines, totals } = await fileOf([
      splitRecord({
        credit: [['supplier', 117.008]],
        debit: [
          ['expense', 100.004],
          ['vat', 17.004],
        ],
      }),
    ]);
    expect(linesOf(lines)).toEqual([
      { account: 'supplier', side: 'credit', amount: 117 },
      { account: 'expense', side: 'debit', amount: 100 },
      { account: 'vat', side: 'debit', amount: 17 },
    ]);
    expect(lineTotals({ lines, totals })).toEqual(totals);
  });

  it('balances charges that are each a fraction of an agora off, and reports none', async () => {
    const offByAFraction = () =>
      splitRecord({ credit: [['supplier', 10.006]], debit: [['expense', 10.004]] });
    const { lines } = await fileOf([offByAFraction(), offByAFraction(), offByAFraction()]);
    expect(sum(lines.filter(line => line.side === 'debit').map(line => line.amount))).toBe(
      sum(lines.filter(line => line.side === 'credit').map(line => line.amount)),
    );
    const { problems, warnings } = await exportOf([offByAFraction(), offByAFraction()]);
    expect({ problems, warnings }).toEqual({ problems: [], warnings: [] });
  });

  it('writes no line for an amount that rounds to nothing', async () => {
    const residue = splitRecord({
      credit: [
        ['customer', 50],
        ['vat', -1e-13],
      ],
      debit: [['bank', 50]],
    });
    const { lines } = await fileOf([residue]);
    expect(linesOf(lines)).toEqual([
      { account: 'customer', side: 'credit', amount: 50 },
      { account: 'bank', side: 'debit', amount: 50 },
    ]);
  });
});

describe('uniform format export: where the rounding difference of a charge goes', () => {
  /** Records of one charge */
  const oneCharge = (...records: IGetLedgerRecordsByChargesIdsResult[]) => {
    for (const record of records) {
      record.charge_id = records[0].charge_id;
    }
    return records;
  };

  it('does not refuse an account whose one line took the difference of many others', async () => {
    // 40.016 against four debits of 10.004: written 40.02 against 40.00, so the supplier's line
    // becomes 40.00, further from its ledger amount than the rounding of one line
    const charge = oneCharge(
      splitRecord({
        credit: [['supplier', 40.016]],
        debit: [
          ['expense', 10.004],
          ['vat', 10.004],
        ],
      }),
      splitRecord({
        credit: [],
        debit: [
          ['bank', 10.004],
          ['settled', 10.004],
        ],
      }),
    );
    const { problems, warnings } = await exportOf(charge);
    expect({ problems, warnings }).toEqual({ problems: [], warnings: [] });
    const { lines, totals } = await fileOf(charge);
    expect(linesOf(lines)[0]).toEqual({ account: 'supplier', side: 'credit', amount: 40 });
    expect(lineTotals({ lines, totals })).toEqual(totals);
  });

  it('does not refuse an account that many charges put their difference on', async () => {
    const charges = Array.from({ length: 50 }, () =>
      splitRecord({
        credit: [['supplier', 117.008]],
        debit: [
          ['expense', 100.004],
          ['vat', 17.004],
        ],
      }),
    );
    const { problems, ledgerAccounts, accounts } = await exportOf(charges);
    const supplier = (list: typeof accounts) => list.find(account => account.id === 'supplier');
    expect(problems).toEqual([]);
    expect(supplier(ledgerAccounts)?.totalCredits).toBeCloseTo(5850.4, 6);
    expect(supplier(accounts)?.totalCredits).toBe(5850);
  });

  it('does not refuse an account whose amounts are all too small for a line', async () => {
    const withResidue = () =>
      splitRecord({
        credit: [
          ['supplier', 10],
          ['vat', 0.004],
        ],
        debit: [['expense', 10.004]],
      });
    const records = [withResidue(), withResidue()];
    const { problems, accounts } = await exportOf(records);
    expect(problems).toEqual([]);
    expect(accounts.find(account => account.id === 'vat')?.totalCredits).toBeUndefined();
    const { lines } = await fileOf(records);
    expect(lines.map(line => line.account)).toEqual(['supplier', 'expense', 'supplier', 'expense']);
  });

  it('takes the first of the largest lines when several are as large', async () => {
    // credit 10.00 + 10.00, debit 10.00 + 5.01 + 5.00: three lines of 10.00, the first is credit
    const charge = oneCharge(
      splitRecord({
        credit: [
          ['supplier', 10.004],
          ['customer', 10.004],
        ],
        debit: [
          ['expense', 10.004],
          ['vat', 5.006],
        ],
      }),
      splitRecord({ credit: [], debit: [['bank', 4.998]] }),
    );
    const { lines, totals } = await fileOf(charge);
    expect(linesOf(lines)).toEqual([
      { account: 'supplier', side: 'credit', amount: 10.01 },
      { account: 'customer', side: 'credit', amount: 10 },
      { account: 'expense', side: 'debit', amount: 10 },
      { account: 'vat', side: 'debit', amount: 5.01 },
      { account: 'bank', side: 'debit', amount: 5 },
    ]);
    expect(lineTotals({ lines, totals })).toEqual(totals);
  });

  it('moves a negative largest line the same way', async () => {
    // a cancelled invoice: -117.01 against -100.00 and -17.00 as written
    const { lines, totals } = await fileOf([
      splitRecord({
        credit: [['supplier', -117.008]],
        debit: [
          ['expense', -100.004],
          ['vat', -17.004],
        ],
      }),
    ]);
    expect(linesOf(lines)).toEqual([
      { account: 'supplier', side: 'credit', amount: -117 },
      { account: 'expense', side: 'debit', amount: -100 },
      { account: 'vat', side: 'debit', amount: -17 },
    ]);
    expect(lineTotals({ lines, totals })).toEqual(totals);
  });

  it('writes no line that the difference leaves at zero, and numbers the rest from 1', async () => {
    // credit 0.01 + 0.01 against debit 0.01: the first credit line goes to zero
    const records = [
      splitRecord({
        credit: [
          ['supplier', 0.006],
          ['customer', 0.006],
        ],
        debit: [['expense', 0.012]],
      }),
    ];
    const { lines, totals } = await fileOf(records);
    expect(lines.map(({ account, side, amount, line }) => ({ account, side, amount, line }))).toEqual([
      { account: 'customer', side: 'credit', amount: 0.01, line: 1 },
      { account: 'expense', side: 'debit', amount: 0.01, line: 2 },
    ]);
    expect(lineTotals({ lines, totals })).toEqual(totals);
    const { problems, warnings } = await exportOf(records);
    expect({ problems, warnings }).toEqual({ problems: [], warnings: [] });
  });

  it('writes nothing for a charge whose only line balances amounts too small for a line', async () => {
    // 0.012 against three debits of 0.004: one written line of 0.01, and nothing to balance it
    const charge = oneCharge(
      splitRecord({
        credit: [['supplier', 0.012]],
        debit: [
          ['expense', 0.004],
          ['vat', 0.004],
        ],
      }),
      splitRecord({ credit: [], debit: [['bank', 0.004]] }),
    );
    const { journalEntries, problems, warnings } = await exportOf(charge);
    expect(journalEntries).toEqual([]);
    expect({ problems, warnings }).toEqual({ problems: [], warnings: [] });
  });
});

describe('reconcileUniformFormat: a charge dated across the end of the period', () => {
  // 1,000 leaves one bank account on 31 December and reaches the other on 2 January: an internal
  // transfer writes one record for each leg, dated at that leg's own date
  const leaves = splitRecord({ credit: [['bank', 1000]], debit: [] }, { invoice: '2025-12-31' });
  leaves.debit_local_amount1 = '1000';
  const arrives = splitRecord({ credit: [], debit: [['settled', 1000]] }, { invoice: '2026-01-02' });
  arrives.credit_local_amount1 = '1000';
  arrives.charge_id = leaves.charge_id;
  const transfer = [leaves, arrives];

  it('lets the export of the year it left in through, with a warning that names the charge', async () => {
    const { problems, warnings } = await exportOf([supplierInvoice(), ...transfer]);
    expect(problems).toEqual([]);
    expect(warnings).toEqual([
      'The journal lines of the period add up to debit 117.00 and credit 1117.00, because one of its charges has ledger records dated outside it',
      `Charge ${leaves.charge_id} (/charges/${leaves.charge_id}) has ledger records dated outside the period, so its journal lines in the period do not balance: debit 0.00, credit 1000.00`,
    ]);
  });

  it('names every such charge, however many, after saying how many there are', async () => {
    const transfers = Array.from({ length: 25 }, () => {
      const leg = splitRecord({ credit: [['bank', 10]], debit: [] }, { invoice: '2025-12-31' });
      const otherLeg = splitRecord({ credit: [], debit: [['settled', 10]] }, { invoice: '2026-01-02' });
      otherLeg.charge_id = leg.charge_id;
      return [leg, otherLeg];
    });
    const { warnings } = await exportOf(transfers.flat());
    expect(warnings).toHaveLength(26);
    expect(warnings[0]).toContain('because 25 of its charges have ledger records dated outside it');
    for (const [index, [leg]] of transfers.entries()) {
      expect(warnings[index + 1]).toContain(`Charge ${leg.charge_id} `);
    }
  });

  it('does the same for the year it arrived in', async () => {
    const { problems, warnings } = await exportOf(transfer, {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    expect(problems).toEqual([]);
    expect(warnings[1]).toContain('debit 1000.00, credit 0.00');
  });

  it('still writes the leg of the period, and totals that are its lines', async () => {
    const { lines, totals } = await fileOf(transfer);
    expect(linesOf(lines)).toEqual([{ account: 'bank', side: 'credit', amount: 1000 }]);
    expect(lineTotals({ lines, totals })).toEqual(totals);
  });
});

describe('reconcileUniformFormat: what refuses an export', () => {
  const unbalanced = () => splitRecord({ credit: [['supplier', 117]], debit: [['expense', 100]] });

  it('names a charge whose whole ledger does not balance, with both sums', async () => {
    const record = unbalanced();
    const { problems, warnings } = await exportOf([supplierInvoice(), record]);
    expect(problems).toEqual([
      `The ledger of charge ${record.charge_id} (/charges/${record.charge_id}) does not balance: debit 100.00, credit 117.00`,
    ]);
    expect(warnings).toEqual([]);
  });

  it('names every such charge, however small each difference', async () => {
    const slightlyOff = () =>
      splitRecord({ credit: [['supplier', 10.01]], debit: [['expense', 10]] });
    const records = [slightlyOff(), slightlyOff(), slightlyOff()];
    const { problems } = await exportOf(records);
    expect(problems).toHaveLength(3);
    for (const [index, record] of records.entries()) {
      expect(problems[index]).toContain(`charge ${record.charge_id} `);
    }
  });

  it('names an account whose lines are not what the ledger has for it', async () => {
    const { injector, journal, ledgerAccounts } = await exportOf([supplierInvoice()]);
    const otherLedger = ledgerAccounts.map(account =>
      account.id === 'vat' ? { ...account, totalDebits: 20 } : account,
    );
    const { problems } = await reconcileUniformFormat(injector, journal, otherLedger);
    expect(problems).toEqual([
      'Account "Account vat" (vat): the ledger records of its journal lines add up to debit 17.00, credit 0.00, and the ledger has debit 20.00, credit 0.00 for it in the period',
    ]);
  });

  it('names an account that has lines and no account record', async () => {
    const { injector, journal, ledgerAccounts } = await exportOf([supplierInvoice()]);
    const withoutVat = ledgerAccounts.filter(account => account.id !== 'vat');
    const { problems } = await reconcileUniformFormat(injector, journal, withoutVat);
    expect(problems).toEqual([
      'Account vat has journal lines (debit 17.00, credit 0.00) and no account record',
    ]);
  });
});

describe('uniformFormatRefusedError', () => {
  const problems = Array.from({ length: 23 }, (_, index) => `Problem ${index + 1}`);

  it('is a GraphQLError, which reaches the user as written, with a code', () => {
    const error = uniformFormatRefusedError(UNIFORM_FORMAT_NOT_BALANCED, problems.slice(0, 2));
    expect(error).toBeInstanceOf(GraphQLError);
    expect(error.extensions.code).toBe(UNIFORM_FORMAT_NOT_BALANCED);
    expect(error.message).toBe(
      'The uniform format files were not produced. Problems to fix first: 2\nProblem 1\nProblem 2',
    );
  });

  it('lists the first 20 problems in the message, counts the rest and carries them all', () => {
    const error = uniformFormatRefusedError(UNIFORM_FORMAT_NOT_BALANCED, problems);
    const lines = error.message.split('\n');
    expect(lines[0]).toContain('Problems to fix first: 23');
    expect(lines.slice(1, 21)).toEqual(problems.slice(0, 20));
    expect(lines.slice(21)).toEqual(['And 3 more']);
    expect(error.extensions.problems).toEqual(problems);
  });

  it('lists warnings the same way', () => {
    expect(listForMessage(problems)).toHaveLength(21);
    expect(listForMessage(problems.slice(0, 20))).toEqual(problems.slice(0, 20));
  });
});
