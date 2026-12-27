import { describe, expect, it } from 'vitest';
import { generateUniformFormatReport } from '@accounter/shaam-uniform-format-generator';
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
import {
  accountsForUniformFormat,
  assertUniformFormatTies,
  journalEntriesForUniformFormat,
  toDebitPositiveBalance,
  uniformFormatTieProblems,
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

function makeContext(
  retainedEarningsTaxCategoryId: string | null = 'retained',
  records: IGetLedgerRecordsByChargesIdsResult[] = RECORDS,
) {
  const allSortCodes = { ...SORT_CODES, ...MORE_SORT_CODES };
  const entities = Object.entries(allSortCodes).map(([id, sort_code]) => ({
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
        // the records in the date range, as the SQL queries filter them by invoice date
        getLedgerRecordsByDates: async ({ fromDate, toDate }: { fromDate: string; toDate: string }) =>
          records.filter(r => r.invoice_date >= fromDate && r.invoice_date <= toDate),
        getLedgerRecordsByEntities: async ({
          fromDate,
          toDate,
        }: {
          fromDate?: string | null;
          toDate?: string | null;
        }) =>
          records.filter(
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
  const [journalEntries, accounts] = await Promise.all([
    journalEntriesForUniformFormat(injector, period.fromDate, period.toDate),
    accountsForUniformFormat(context, {} as never, period.fromDate, period.toDate),
  ]);
  return { journalEntries, accounts };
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

  it('numbers the lines of a record from 1 under one transaction number', async () => {
    const { lines } = await fileOf([supplierInvoice()]);
    expect(lines.map(line => line.line)).toEqual([1, 2, 3]);
    expect(new Set(lines.map(line => line.transaction)).size).toBe(1);
  });

  it('writes lines whose debits equal their credits in every record', async () => {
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
      60, 100,
    ]);
    expect(lines.map(line => line.valueDate)).toContain('20260103');
    expect(lines.map(line => line.valueDate)).not.toContain('20250105');
  });

  it('adds up the totals of an account from the same records as its lines', async () => {
    const { lines, totals } = await fileOf(records);
    expect(totals.expense).toEqual({ debit: 160, credit: 0 });
    expect(lineTotals({ lines, totals })).toEqual(totals);
  });

  it('passes the check of the lines against the accounts', async () => {
    const { journalEntries, accounts } = await exportOf(records);
    expect(uniformFormatTieProblems(journalEntries, accounts)).toEqual([]);
    expect(() => assertUniformFormatTies(journalEntries, accounts)).not.toThrow();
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

  it('passes the check of the lines against the accounts', async () => {
    const { journalEntries, accounts } = await exportOf([debitOnly, creditOnly]);
    expect(uniformFormatTieProblems(journalEntries, accounts)).toEqual([]);
  });
});

describe('assertUniformFormatTies', () => {
  const unbalanced = () => splitRecord({ credit: [['supplier', 117]], debit: [['expense', 100]] });

  it('names the charges that do not balance when the lines of the period do not', async () => {
    const record = unbalanced();
    const { journalEntries, accounts } = await exportOf([supplierInvoice(), record]);
    expect(uniformFormatTieProblems(journalEntries, accounts)).toEqual([
      'The journal lines of the period do not balance: debit 217.00, credit 234.00',
      `Charge ${record.charge_id} (/charges/${record.charge_id}): its lines in the period add up to debit 100.00, credit 117.00`,
    ]);
  });

  it('accepts charges that balance each other when the lines of the period balance', async () => {
    const { journalEntries, accounts } = await exportOf([
      splitRecord({ credit: [], debit: [['expense', 90]] }),
      splitRecord({ credit: [['bank', 90]], debit: [] }),
    ]);
    expect(uniformFormatTieProblems(journalEntries, accounts)).toEqual([]);
  });

  it('names an account whose lines do not add up to its totals, with both pairs of sums', async () => {
    const { journalEntries, accounts } = await exportOf([supplierInvoice()]);
    const withWrongTotal = accounts.map(account =>
      account.id === 'vat' ? { ...account, totalDebits: 20 } : account,
    );
    expect(uniformFormatTieProblems(journalEntries, withWrongTotal)).toEqual([
      'Account "Account vat" (vat): its journal lines add up to debit 17.00, credit 0.00, and its totals for the period are debit 20.00, credit 0.00',
    ]);
  });

  it('names an account that has lines and no account record', async () => {
    const { journalEntries, accounts } = await exportOf([supplierInvoice()]);
    const withoutVat = accounts.filter(account => account.id !== 'vat');
    expect(uniformFormatTieProblems(journalEntries, withoutVat)).toEqual([
      'Account vat has journal lines (debit 17.00, credit 0.00) and no account record',
    ]);
  });

  it('ignores a difference under half an agora', async () => {
    const { journalEntries, accounts } = await exportOf([
      splitRecord({ credit: [['supplier', 0.1 + 0.2]], debit: [['expense', 0.3]] }),
      splitRecord({ credit: [['supplier', 10.004]], debit: [['expense', 10]] }),
    ]);
    expect(uniformFormatTieProblems(journalEntries, accounts)).toEqual([]);
  });

  it('reports every problem in one message', async () => {
    const records = [unbalanced(), unbalanced(), unbalanced()];
    const { journalEntries, accounts } = await exportOf(records);
    const withWrongTotal = accounts.map(account =>
      account.id === 'expense' ? { ...account, totalDebits: 1 } : account,
    );
    let message = '';
    try {
      assertUniformFormatTies(journalEntries, withWrongTotal);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('(5 problems)');
    expect(message).toContain('do not balance: debit 300.00, credit 351.00');
    for (const record of records) {
      expect(message).toContain(`Charge ${record.charge_id} (/charges/${record.charge_id})`);
    }
    expect(message).toContain('Account "Account expense" (expense)');
    expect(message).not.toContain('more');
  });

  it('lists the first 20 problems and counts the rest', async () => {
    const records = Array.from({ length: 23 }, unbalanced);
    const { journalEntries, accounts } = await exportOf(records);
    let message = '';
    try {
      assertUniformFormatTies(journalEntries, accounts);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('(24 problems)');
    expect(message.match(/Charge charge-/g)).toHaveLength(19);
    expect(message).toMatch(/\. And 4 more$/);
  });
});
