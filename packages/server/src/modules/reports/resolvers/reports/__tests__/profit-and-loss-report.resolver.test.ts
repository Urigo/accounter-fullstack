import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { FinancialEntitiesProvider } from '../../../../financial-entities/providers/financial-entities.provider.js';
import type { IGetAllFinancialEntitiesResult } from '../../../../financial-entities/types.js';
import { LedgerProvider } from '../../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByDatesResult } from '../../../../ledger/types.js';
import { profitAndLossReport } from '../profit-and-loss-report.resolver.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../../financial-entities/providers/classification-history.provider.js';

/**
 * Characterisation of the profit and loss report resolver with invented figures: what it returns
 * per year (the lines, their order, the tax line and the net profit) is pinned so that moving the
 * per-year computation into a shared helper cannot change it.
 */

let nextId = 0;

function record(
  invoiceDate: string,
  debit: string,
  credit: string,
  amount: number,
): IGetLedgerRecordsByDatesResult {
  nextId += 1;
  return {
    id: `record-${nextId}`,
    invoice_date: invoiceDate,
    debit_entity1: debit,
    debit_local_amount1: String(amount),
    credit_entity1: credit,
    credit_local_amount1: String(amount),
    debit_entity2: null,
    debit_local_amount2: null,
    credit_entity2: null,
    credit_local_amount2: null,
  } as unknown as IGetLedgerRecordsByDatesResult;
}

const FINANCIAL_ENTITIES = [
  { id: 'bank', sort_code: 100 },
  { id: 'revenue', sort_code: 800 },
  { id: 'cogs', sort_code: 910 },
  { id: 'rnd', sort_code: 920 },
  { id: 'marketing', sort_code: 935 },
  { id: 'admin', sort_code: 940 },
  { id: 'finance', sort_code: 990 },
  { id: 'other-income', sort_code: 995 },
  { id: 'income-tax', sort_code: 999 },
] as unknown as IGetAllFinancialEntitiesResult[];

const LEDGER = [
  record('2022-05-01', 'bank', 'revenue', 7000), // outside every requested year
  record('2023-02-01', 'bank', 'revenue', 4000),
  record('2023-03-01', 'cogs', 'bank', 1000),
  record('2023-04-01', 'rnd', 'bank', 800),
  record('2024-01-15', 'bank', 'revenue', 6000),
  record('2024-02-15', 'marketing', 'bank', 200),
  record('2024-03-15', 'admin', 'bank', 300),
  record('2024-04-15', 'finance', 'bank', 50),
  record('2024-05-15', 'bank', 'other-income', 25),
  record('2024-06-15', 'income-tax', 'bank', 400),
  record('2025-01-01', 'bank', 'revenue', 9000),
  record('2025-12-31', 'rnd', 'bank', 2000),
];

function fakeInjector(ledger: IGetLedgerRecordsByDatesResult[] = LEDGER) {
  const getLedgerRecordsByDates = vi.fn(async () => ledger);
  const providers = new Map<unknown, unknown>([
    // no classification was ever changed from a tax year on
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    [LedgerProvider, { getLedgerRecordsByDates }],
    [FinancialEntitiesProvider, { getAllFinancialEntities: async () => FINANCIAL_ENTITIES }],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return { injector, getLedgerRecordsByDates };
}

/** The part of the report the resolver itself computes (the field resolvers add currencies). */
interface YearResult {
  year: number;
  revenue: { amount: number };
  costOfSales: { amount: number };
  grossProfit: number;
  researchAndDevelopmentExpenses: { amount: number };
  marketingExpenses: { amount: number };
  managementAndGeneralExpenses: { amount: number };
  operatingProfit: number;
  financialExpenses: { amount: number };
  otherIncome: { amount: number };
  profitBeforeTax: number;
  tax: number;
  netProfit: number;
}

interface ReportResult {
  id: string;
  report: YearResult;
  reference: YearResult[];
}

/** The numbers of a year, without the ledger records behind them. */
function figures(year: YearResult) {
  return {
    year: year.year,
    revenue: year.revenue.amount,
    costOfSales: year.costOfSales.amount,
    grossProfit: year.grossProfit,
    researchAndDevelopmentExpenses: year.researchAndDevelopmentExpenses.amount,
    marketingExpenses: year.marketingExpenses.amount,
    managementAndGeneralExpenses: year.managementAndGeneralExpenses.amount,
    operatingProfit: year.operatingProfit,
    financialExpenses: year.financialExpenses.amount,
    otherIncome: year.otherIncome.amount,
    profitBeforeTax: year.profitBeforeTax,
    tax: year.tax,
    netProfit: year.netProfit,
  };
}

async function run(reportYear: number, referenceYears: number[], ledger?: typeof LEDGER) {
  const { injector, getLedgerRecordsByDates } = fakeInjector(ledger);
  const result = await profitAndLossReport(
    {},
    { reportYear, referenceYears },
    { injector } as unknown as GraphQLModules.Context,
    {} as never,
  );
  return { result: result as unknown as ReportResult, getLedgerRecordsByDates };
}

describe('profitAndLossReport', () => {
  it('reads the ledger from the first to the last requested year', async () => {
    const { getLedgerRecordsByDates } = await run(2024, [2023, 2025]);
    expect(getLedgerRecordsByDates).toHaveBeenCalledWith({
      fromDate: '2023-01-01',
      toDate: '2025-12-31',
    });
  });

  it('returns the report year and the reference years in the order they were asked', async () => {
    const { result } = await run(2024, [2025, 2023]);
    expect(result.report.year).toBe(2024);
    expect(result.reference.map(year => year.year)).toEqual([2025, 2023]);
  });

  it('has another id with other reference years, which are part of its content', async () => {
    const alone = await run(2024, []);
    const compared = await run(2024, [2023]);
    expect(alone.result.id).toBe('profit-and-loss-2024');
    expect(compared.result.id).toBe('profit-and-loss-2024-2023');
  });

  it('computes every line of a year from its own ledger records', async () => {
    const { result } = await run(2024, [2023, 2025]);
    expect(figures(result.report)).toEqual({
      year: 2024,
      revenue: 6000,
      costOfSales: 0,
      grossProfit: 6000,
      researchAndDevelopmentExpenses: 0,
      marketingExpenses: -200,
      managementAndGeneralExpenses: -300,
      operatingProfit: 5500,
      financialExpenses: -50,
      otherIncome: 25,
      profitBeforeTax: 5475,
      tax: -400,
      netProfit: 5075,
    });
    const [reference2023, reference2025] = result.reference;
    expect(figures(reference2023)).toEqual({
      year: 2023,
      revenue: 4000,
      costOfSales: -1000,
      grossProfit: 3000,
      researchAndDevelopmentExpenses: -800,
      marketingExpenses: 0,
      managementAndGeneralExpenses: 0,
      operatingProfit: 2200,
      financialExpenses: 0,
      otherIncome: 0,
      profitBeforeTax: 2200,
      tax: 0,
      netProfit: 2200,
    });
    expect(figures(reference2025)).toEqual({
      year: 2025,
      revenue: 9000,
      costOfSales: 0,
      grossProfit: 9000,
      researchAndDevelopmentExpenses: -2000,
      marketingExpenses: 0,
      managementAndGeneralExpenses: 0,
      operatingProfit: 7000,
      financialExpenses: 0,
      otherIncome: 0,
      profitBeforeTax: 7000,
      tax: 0,
      netProfit: 7000,
    });
  });

  it('keeps the records behind a line, by sort code and financial entity', async () => {
    const { result } = await run(2024, []);
    const revenue = result.report.revenue as unknown as {
      records: {
        sortCode: number;
        amount: number;
        records: { financialEntityId: string; amount: number; ledgerRecords: { id: string }[] }[];
      }[];
    };
    expect(revenue.records).toHaveLength(1);
    expect(revenue.records[0]).toMatchObject({ sortCode: 800, amount: 6000 });
    expect(revenue.records[0].records).toHaveLength(1);
    expect(revenue.records[0].records[0]).toMatchObject({
      financialEntityId: 'revenue',
      amount: 6000,
    });
    expect(revenue.records[0].records[0].ledgerRecords).toHaveLength(1);
  });

  it('gives a requested year with no records zeros, and ignores records of other years', async () => {
    const { result } = await run(2026, [2022, 2021], [LEDGER[0]]);
    expect(figures(result.report)).toMatchObject({ year: 2026, revenue: 0, netProfit: 0 });
    expect(result.reference.map(year => figures(year).revenue)).toEqual([7000, 0]);
  });

  it('drops a reference year equal to the report year, and counts a repeated one once', async () => {
    const { result } = await run(2024, [2024, 2023, 2023]);
    expect(result.reference.map(year => year.year)).toEqual([2023]);
  });

  it('counts a record on the last day of a year in that year', async () => {
    const { result } = await run(2025, []);
    expect(figures(result.report).researchAndDevelopmentExpenses).toBe(-2000);
  });

  it('counts both sides of one record when both are profit and loss entities', async () => {
    // debit research and development, credit revenue: one record moves two lines
    const { result } = await run(2024, [], [record('2024-01-15', 'rnd', 'revenue', 500)]);
    expect(figures(result.report)).toMatchObject({
      revenue: 500,
      researchAndDevelopmentExpenses: -500,
      grossProfit: 500,
      operatingProfit: 0,
      netProfit: 0,
    });
    const revenue = result.report.revenue as unknown as {
      records: { records: { ledgerRecords: { id: string }[] }[] }[];
    };
    const rnd = result.report.researchAndDevelopmentExpenses as unknown as typeof revenue;
    // the same ledger record is behind both lines
    expect(revenue.records[0].records[0].ledgerRecords.map(found => found.id)).toEqual(
      rnd.records[0].records[0].ledgerRecords.map(found => found.id),
    );
  });

  it('leaves out an entity that is not in the entities map, and reports it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const { result } = await run(
        2024,
        [],
        [
          record('2024-01-15', 'bank', 'revenue', 700),
          record('2024-02-15', 'ghost', 'bank', 300), // an expense of an unknown entity
          record('2024-03-15', 'ghost', 'revenue', 100), // its known side still counts
        ],
      );
      expect(figures(result.report)).toMatchObject({
        revenue: 800,
        costOfSales: 0,
        researchAndDevelopmentExpenses: 0,
        marketingExpenses: 0,
        managementAndGeneralExpenses: 0,
        netProfit: 800,
      });
      expect(error).toHaveBeenCalledWith('No sort code for financial entity ghost');
      expect(error).toHaveBeenCalledTimes(2);
    } finally {
      error.mockRestore();
    }
  });

  it('rejects a year before 2000', async () => {
    await expect(run(1999, [])).rejects.toThrow('Invalid year');
  });
});
