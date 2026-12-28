import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByDatesResult } from '../../../ledger/types.js';
import { readWorkbook, type SheetRecords } from '../../helpers/__tests__/read-workbook.js';
import { reportXlsxResolvers } from '../report-xlsx.resolver.js';

/** The yearly ledger's Excel file, from invented records to the cells of the file */

const ENTITIES = [
  { id: 'bank', name: 'Bank', sort_code: 100 },
  { id: 'vat', name: 'VAT', sort_code: 200 },
  { id: 'salary-payable', name: 'Salaries payable', sort_code: 210 },
  { id: 'pension-payable', name: 'Pension payable', sort_code: 211 },
  { id: 'client', name: 'Client', sort_code: 300 },
  { id: 'revenue', name: 'Revenue', sort_code: 800 },
  { id: 'salaries', name: 'Salaries', sort_code: 920 },
  { id: 'revaluation', name: 'Revaluation', sort_code: 990 },
];

const CHARGES = [
  { id: 'invoice', type: 'COMMON', user_description: 'Consulting in March' },
  { id: 'payroll', type: 'PAYROLL', user_description: 'Salaries of April' },
  { id: 'year-end', type: 'FINANCIAL', user_description: 'Revaluation of 2024' },
];

function record(
  overrides: Partial<IGetLedgerRecordsByDatesResult>,
): IGetLedgerRecordsByDatesResult {
  return {
    owner_id: 'owner',
    currency: 'ILS',
    value_date: overrides.invoice_date,
    description: null,
    reference1: null,
    debit_entity1: null,
    debit_local_amount1: null,
    debit_foreign_amount1: null,
    debit_entity2: null,
    debit_local_amount2: null,
    debit_foreign_amount2: null,
    credit_entity1: null,
    credit_local_amount1: null,
    credit_foreign_amount1: null,
    credit_entity2: null,
    credit_local_amount2: null,
    credit_foreign_amount2: null,
    ...overrides,
  } as IGetLedgerRecordsByDatesResult;
}

const LEDGER = [
  // one debit against two credits, in a foreign currency
  record({
    id: 'r1',
    charge_id: 'invoice',
    invoice_date: '2024-03-10',
    value_date: '2024-03-12',
    currency: 'USD',
    description: 'Invoice 17',
    reference1: '17',
    debit_entity1: 'client',
    debit_local_amount1: '1180.00',
    debit_foreign_amount1: '295.00',
    credit_entity1: 'revenue',
    credit_local_amount1: '1000.00',
    credit_foreign_amount1: '250.00',
    credit_entity2: 'vat',
    credit_local_amount2: '180.00',
    credit_foreign_amount2: '45.00',
  }),
  // a payroll charge: records with one side each, which balance only together
  record({
    id: 'r2',
    charge_id: 'payroll',
    invoice_date: '2024-04-30',
    debit_entity1: 'salaries',
    debit_local_amount1: '500.00',
    credit_local_amount1: '500.00',
  }),
  record({
    id: 'r3',
    charge_id: 'payroll',
    invoice_date: '2024-04-30',
    credit_entity1: 'salary-payable',
    credit_local_amount1: '400.00',
    debit_local_amount1: '400.00',
  }),
  record({
    id: 'r4',
    charge_id: 'payroll',
    invoice_date: '2024-04-30',
    credit_entity1: 'pension-payable',
    credit_local_amount1: '100.00',
    debit_local_amount1: '100.00',
  }),
  record({
    id: 'r5',
    charge_id: 'year-end',
    invoice_date: '2024-12-31',
    description: 'Revaluation',
    debit_entity1: 'bank',
    debit_local_amount1: '60.00',
    credit_entity1: 'revaluation',
    credit_local_amount1: '60.00',
  }),
];

const BALANCES_BEFORE_THE_YEAR = [
  { entity_id: 'bank', sum: '-700.00' },
  { entity_id: 'client', sum: '-300.00' },
  { entity_id: 'revenue', sum: '1000.00' },
];

async function ledgerWorkbook(): Promise<Record<string, SheetRecords>> {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: 'owner',
          defaultLocalCurrency: 'ILS',
          general: { taxCategories: { retainedEarningsTaxCategoryId: null } },
        }),
      },
    ],
    [
      LedgerProvider,
      {
        getLedgerRecordsByDates: async () => LEDGER,
        getLedgerBalancesBeforeDate: async () => BALANCES_BEFORE_THE_YEAR,
      },
    ],
    [FinancialEntitiesProvider, { getAllFinancialEntities: async () => ENTITIES }],
    // no classification was ever changed from a tax year on
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    [
      ChargesProvider,
      {
        getChargeByIdLoader: {
          loadMany: async (ids: string[]) =>
            ids.map(id => CHARGES.find(charge => charge.id === id)),
        },
      },
    ],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  const resolver = reportXlsxResolvers.Query!.yearlyLedgerReportXlsx as unknown as (
    parent: unknown,
    args: { year: number },
    context: { injector: Injector },
  ) => Promise<{ fileName: string; encodedContent: string }>;
  const file = await resolver({}, { year: 2024 }, { injector });
  expect(file.fileName).toBe('ledger_2024.xlsx');
  return readWorkbook(Buffer.from(file.encodedContent, 'base64'));
}

const rowOf = (sheet: SheetRecords, account: string, recordId: string) =>
  sheet.find(row => row['Account ID'] === account && row['Ledger record ID'] === recordId);

const sum = (sheet: SheetRecords, column: string) =>
  sheet.reduce((total, row) => total + Number(row[column] ?? 0), 0);

describe('yearlyLedgerReportXlsx', () => {
  it('writes the account, the currency and the IDs on every movement', async () => {
    const { Ledger } = await ledgerWorkbook();
    expect(rowOf(Ledger, 'client', 'r1')).toEqual({
      'Account ID': 'client',
      Account: 'Client',
      'Sort code': 300,
      // the serial numbers of 10 and 12 March 2024
      'Invoice date': 45_361,
      'Value date': 45_363,
      Description: 'Invoice 17',
      Reference: '17',
      'Counter accounts': 'Revenue; VAT',
      'Counter account IDs': 'revenue; vat',
      'Debit (ILS)': 1180,
      'Credit (ILS)': null,
      // opened at -300
      'Balance (ILS)': -1480,
      Currency: 'USD',
      'Debit in currency': 295,
      'Credit in currency': null,
      'Charge type': 'COMMON',
      'Charge ID': 'invoice',
      'Ledger record ID': 'r1',
    });
    expect(rowOf(Ledger, 'vat', 'r1')).toMatchObject({
      'Counter account IDs': 'client',
      'Credit (ILS)': 180,
      'Credit in currency': 45,
    });
  });

  it('takes the counter accounts of a one-sided record from the rest of its charge', async () => {
    const { Ledger } = await ledgerWorkbook();
    expect(rowOf(Ledger, 'salaries', 'r2')).toMatchObject({
      'Counter account IDs': 'salary-payable; pension-payable',
    });
    expect(rowOf(Ledger, 'pension-payable', 'r4')).toMatchObject({
      'Counter account IDs': 'salaries',
    });
  });

  it('opens each account with its balance from before the year', async () => {
    const { Ledger } = await ledgerWorkbook();
    const openings = Ledger.filter(row => row['Description'] === 'Opening balance');
    expect(openings.find(row => row['Account ID'] === 'bank')).toMatchObject({
      'Balance (ILS)': -700,
      'Debit (ILS)': null,
      'Credit (ILS)': null,
    });
    // a profit and loss account opens at zero
    expect(openings.find(row => row['Account ID'] === 'revenue')).toMatchObject({
      'Balance (ILS)': 0,
    });
  });

  it('lists the accounts with totals that agree with the movements', async () => {
    const { Ledger, Accounts } = await ledgerWorkbook();
    const totals = Accounts.at(-1)!;
    expect(totals).toMatchObject({
      Account: 'Total',
      'Opening balance (ILS)': 0,
      'Debit (ILS)': 1740,
      'Credit (ILS)': 1740,
      'Closing balance (ILS)': 0,
    });
    expect(sum(Ledger, 'Debit (ILS)')).toBe(1740);
    expect(sum(Ledger, 'Credit (ILS)')).toBe(1740);
    expect(Accounts.at(-2)).toMatchObject({
      Account: "Prior years' result",
      'Opening balance (ILS)': 1000,
    });
  });

  it('puts the journal entries of the financial charges on a sheet of their own', async () => {
    const { 'Financial charges': entries } = await ledgerWorkbook();
    expect(entries.map(row => [row['Charge'], row['Account'], row['Debit (ILS)'], row['Credit (ILS)']])).toEqual([
      ['Revaluation of 2024', 'Bank', 60, null],
      ['Revaluation of 2024', 'Revaluation', null, 60],
    ]);
  });
});
