import { getTimelessDateYear } from '../../../shared/helpers/index.js';
import {
  EMPTY_CLASSIFICATION_TIMELINE,
  type ClassificationTimeline,
} from '../../financial-entities/helpers/classification-history.helper.js';
import type { IGetFinancialEntitiesByIdsResult } from '../../financial-entities/types.js';
import type { IGetLedgerRecordsByDatesResult } from '../../ledger/types.js';
import {
  FilteringOptions,
  recordsByFinancialEntityIdAndSortCodeValidations,
} from './misc.helper.js';

export type LedgerRecordDecorations = Partial<{
  credit_entity_sort_code1: number;
  credit_entity_sort_code2: number;
  debit_entity_sort_code1: number;
  debit_entity_sort_code2: number;
}>;

export type DecoratedLedgerRecord = IGetLedgerRecordsByDatesResult & LedgerRecordDecorations;

export function decorateLedgerRecords(
  ledgerRecords: IGetLedgerRecordsByDatesResult[],
  financialEntitiesDict: Map<string, IGetFinancialEntitiesByIdsResult>,
): DecoratedLedgerRecord[] {
  return ledgerRecords.map(record => {
    const sortCodes: LedgerRecordDecorations = {};
    if (record.credit_entity1) {
      const sortCode = financialEntitiesDict.get(record.credit_entity1)?.sort_code;
      if (!sortCode) {
        console.error(`No sort code for financial entity ${record.credit_entity1}`);
      }
      sortCodes.credit_entity_sort_code1 = sortCode ?? undefined;
    }
    if (record.credit_entity2) {
      const sortCode = financialEntitiesDict.get(record.credit_entity2)?.sort_code;
      if (!sortCode) {
        console.error(`No sort code for financial entity ${record.credit_entity2}`);
      }
      sortCodes.credit_entity_sort_code2 = sortCode ?? undefined;
    }
    if (record.debit_entity1) {
      const sortCode = financialEntitiesDict.get(record.debit_entity1)?.sort_code;
      if (!sortCode) {
        console.error(`No sort code for financial entity ${record.debit_entity1}`);
      }
      sortCodes.debit_entity_sort_code1 = sortCode ?? undefined;
    }
    if (record.debit_entity2) {
      const sortCode = financialEntitiesDict.get(record.debit_entity2)?.sort_code;
      if (!sortCode) {
        console.error(`No sort code for financial entity ${record.debit_entity2}`);
      }
      sortCodes.debit_entity_sort_code2 = sortCode ?? undefined;
    }
    return {
      ...record,
      ...sortCodes,
    };
  });
}

/**
 * Sort codes of the "Revenue" line of the Profit & Loss report. Anything that reports revenue
 * (the annual revenue report, form 901A) reads this, so it cannot drift from the P&L.
 */
export const REVENUE_SORT_CODES: readonly number[] = [800, 810];

export function isRevenueSortCode(sortCode: number | null | undefined): boolean {
  return sortCode != null && REVENUE_SORT_CODES.includes(sortCode);
}

/**
 * Sort codes of the "Research and development" line of the Profit & Loss report (GAAP R&D
 * expenses). Anything that needs to tell whether an expense is R&D (form 973 Part B) reads this, so
 * it cannot drift from the P&L.
 */
export const RESEARCH_AND_DEVELOPMENT_SORT_CODES: readonly number[] = [
  920, 921, 922, 923, 924, 925, 930, 931,
];

export function isResearchAndDevelopmentSortCode(sortCode: number | null | undefined): boolean {
  return sortCode != null && RESEARCH_AND_DEVELOPMENT_SORT_CODES.includes(sortCode);
}

const COST_OF_SALES_SORT_CODES: readonly number[] = [910, 911, 912, 915];
const MARKETING_SORT_CODES: readonly number[] = [935, 936];
const MANAGEMENT_AND_GENERAL_SORT_CODES: readonly number[] = [
  940, 941, 942, 943, 944, 945, 946, 947, 948,
];
const FINANCIAL_SORT_CODES: readonly number[] = [990, 991, 992];
const OTHER_INCOME_SORT_CODES: readonly number[] = [995];

/**
 * The sort codes of the operating expense lines of the Profit & Loss report: cost of sales, R&D,
 * marketing, and management and general. (Not revenue, financial or other income.)
 */
export const PROFIT_LOSS_OPERATING_EXPENSE_SORT_CODES: readonly number[] = [
  ...COST_OF_SALES_SORT_CODES,
  ...RESEARCH_AND_DEVELOPMENT_SORT_CODES,
  ...MARKETING_SORT_CODES,
  ...MANAGEMENT_AND_GENERAL_SORT_CODES,
];

/** Every sort code that is a line of the Profit & Loss report (the others are balance-sheet accounts). */
export const PROFIT_LOSS_SORT_CODES: readonly number[] = [
  ...REVENUE_SORT_CODES,
  ...COST_OF_SALES_SORT_CODES,
  ...RESEARCH_AND_DEVELOPMENT_SORT_CODES,
  ...MARKETING_SORT_CODES,
  ...MANAGEMENT_AND_GENERAL_SORT_CODES,
  ...FINANCIAL_SORT_CODES,
  ...OTHER_INCOME_SORT_CODES,
];

export function getProfitLossReportAmounts(decoratedLedgerRecords: DecoratedLedgerRecord[]) {
  const revenueFilter: FilteringOptions = {
    rule: (_, sortCode) => isRevenueSortCode(sortCode),
  };
  const costOfSalesFilter: FilteringOptions = {
    rule: (_, sortCode) => COST_OF_SALES_SORT_CODES.includes(sortCode),
  };
  const researchAndDevelopmentExpensesFilter: FilteringOptions = {
    rule: (_, sortCode) => isResearchAndDevelopmentSortCode(sortCode),
  };
  const marketingExpensesFilter: FilteringOptions = {
    rule: (_, sortCode) => MARKETING_SORT_CODES.includes(sortCode),
  };
  const managementAndGeneralExpensesFilter: FilteringOptions = {
    rule: (_, sortCode) => MANAGEMENT_AND_GENERAL_SORT_CODES.includes(sortCode),
  };
  const financialExpensesFilter: FilteringOptions = {
    rule: (_, sortCode) => FINANCIAL_SORT_CODES.includes(sortCode),
  };
  const otherIncomeFilter: FilteringOptions = {
    rule: (_, sortCode) => OTHER_INCOME_SORT_CODES.includes(sortCode),
  };
  const [
    revenue,
    costOfSales,
    researchAndDevelopmentExpenses,
    marketingExpenses,
    managementAndGeneralExpenses,
    financialExpenses,
    otherIncome,
  ] = recordsByFinancialEntityIdAndSortCodeValidations(decoratedLedgerRecords, [
    revenueFilter,
    costOfSalesFilter,
    researchAndDevelopmentExpensesFilter,
    marketingExpensesFilter,
    managementAndGeneralExpensesFilter,
    financialExpensesFilter,
    otherIncomeFilter,
  ]);
  const { amount: revenueAmount, records: revenueRecords } = revenue;
  const { amount: costOfSalesAmount, records: costOfSalesRecords } = costOfSales;

  const grossProfitAmount = revenueAmount + costOfSalesAmount;

  const {
    amount: researchAndDevelopmentExpensesAmount,
    records: researchAndDevelopmentExpensesRecords,
  } = researchAndDevelopmentExpenses;

  const { amount: marketingExpensesAmount, records: marketingExpensesRecords } = marketingExpenses;

  const {
    amount: managementAndGeneralExpensesAmount,
    records: managementAndGeneralExpensesRecords,
  } = managementAndGeneralExpenses;

  const operatingProfitAmount =
    grossProfitAmount +
    researchAndDevelopmentExpensesAmount +
    marketingExpensesAmount +
    managementAndGeneralExpensesAmount;

  const { amount: financialExpensesAmount, records: financialExpensesRecords } = financialExpenses;
  const { amount: otherIncomeAmount, records: otherIncomeRecords } = otherIncome;

  const profitBeforeTaxAmount = operatingProfitAmount + financialExpensesAmount + otherIncomeAmount;
  const profitBeforeTaxRecords = [
    ...revenueRecords,
    ...costOfSalesRecords,
    ...researchAndDevelopmentExpensesRecords,
    ...marketingExpensesRecords,
    ...managementAndGeneralExpensesRecords,
    ...financialExpensesRecords,
    ...otherIncomeRecords,
  ];
  const profitBeforeTax = {
    amount: profitBeforeTaxAmount,
    records: profitBeforeTaxRecords,
  };

  return {
    revenue,

    costOfSales,

    grossProfitAmount,

    researchAndDevelopmentExpenses,

    marketingExpenses,

    managementAndGeneralExpenses,

    operatingProfitAmount,

    financialExpenses,

    otherIncome,

    profitBeforeTax,
  };
}

export type ProfitLossReportAmounts = ReturnType<typeof getProfitLossReportAmounts>;

/** The books of one calendar year: its decorated ledger records and the P&L lines computed from them. */
export interface YearProfitLoss {
  year: number;
  /** The ledger records invoiced in the year, with the sort codes of their financial entities. */
  decoratedLedgerRecords: DecoratedLedgerRecord[];
  /** The P&L lines of the year (revenue, cost of sales, R&D, ...), as the P&L report shows them. */
  amounts: ProfitLossReportAmounts;
}

/**
 * The P&L lines of each of `years`, from one list of ledger records. Pure: it reads no provider, so
 * the P&L report, the annual tax data and the form 973 Part B all get their per-year lines from the
 * same computation.
 *
 * - A record belongs to the year of its invoice date; records of other years are ignored.
 * - Every requested year gets an entry, with zero amounts when it has no records (the books do not
 *   say whether such a year is covered: that is the caller's to know).
 * - The result is in the order of `years`; a repeated year is computed once, at its first place.
 * - Each year is decorated and summed on its own, so the result does not depend on which other
 *   years are asked for.
 */
export function profitLossByYears(
  ledgerRecords: readonly IGetLedgerRecordsByDatesResult[],
  financialEntitiesById: Map<string, IGetFinancialEntitiesByIdsResult>,
  years: readonly number[],
  /** Each year is then read with the sort codes its entities had in that year */
  timeline: ClassificationTimeline = EMPTY_CLASSIFICATION_TIMELINE,
): Map<number, YearProfitLoss> {
  const recordsByYear = new Map<number, IGetLedgerRecordsByDatesResult[]>(
    years.map(year => [year, []]),
  );
  for (const record of ledgerRecords) {
    recordsByYear.get(getTimelessDateYear(record.invoice_date))?.push(record);
  }
  const result = new Map<number, YearProfitLoss>();
  for (const [year, records] of recordsByYear) {
    const decoratedLedgerRecords = decorateLedgerRecords(
      records,
      timeline.entitiesByIdAt(financialEntitiesById, year),
    );
    result.set(year, {
      year,
      decoratedLedgerRecords,
      amounts: getProfitLossReportAmounts(decoratedLedgerRecords),
    });
  }
  return result;
}
