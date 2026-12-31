import type { Injector } from 'graphql-modules';
import {
  endOfTimelessYear,
  getTimelessDateYear,
  timelessDateFromParts,
} from '../../../shared/helpers/index.js';
import type { AdminContext } from '../../admin-context/types.js';
import type { ClassificationTimeline } from '../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import type { IGetAllFinancialEntitiesResult } from '../../financial-entities/types.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByDatesResult } from '../../ledger/types.js';
import { SortCodesProvider } from '../../sort-codes/providers/sort-codes.provider.js';
import type { IGetAllSortCodesResult } from '../../sort-codes/types.js';
import {
  profitLossByYears,
  type DecoratedLedgerRecord,
  type ProfitLossReportAmounts,
} from './profit-and-loss.helper.js';
import { calculateTaxAmounts, calculateYearTax } from './tax.helper.js';

export type { ProfitLossReportAmounts };
export type TaxAmounts = Awaited<ReturnType<typeof calculateTaxAmounts>>;

/** A business's books up to the end of a tax year, with the year's P&L and tax computation. */
export type AnnualTaxData = {
  year: number;
  /** The owner whose books and settings were read (see `loadAnnualTaxData`). */
  ownerId: string;
  /** Every ledger record of the owner from the start of the books up to the end of `year`. */
  ledgerRecords: IGetLedgerRecordsByDatesResult[];
  /** `ledgerRecords` grouped by the year of their invoice date. */
  ledgerByYear: Map<number, IGetLedgerRecordsByDatesResult[]>;
  financialEntities: IGetAllFinancialEntitiesResult[];
  financialEntitiesById: Map<string, IGetAllFinancialEntitiesResult>;
  sortCodes: IGetAllSortCodesResult[];
  /**
   * What the entities and sort codes were classified as in earlier tax years. The entities and
   * sort codes above carry their current classification: read a year through this.
   */
  classificationTimeline: ClassificationTimeline;
  /** Decorated (sort-coded) ledger of `year` and the two years before it (R&D, section 20A). */
  decoratedLedgerByYear: Map<number, DecoratedLedgerRecord[]>;
  /** Decorated ledger of `year` alone. */
  decoratedLedgerRecords: DecoratedLedgerRecord[];
  /** P&L amounts (books) of `year`. */
  profitLoss: ProfitLossReportAmounts;
  /** P&L amounts of `year` and the two years before it. */
  profitLossByYear: Map<number, ProfitLossReportAmounts>;
  /** The year's R&D expenses for tax, added back to profit (positive); see `researchAndDevelopmentForTax`. */
  researchAndDevelopmentAddBack: number;
  /** A third of the R&D expenses of `year` and the two years before it (section 20A). */
  taxableCumulativeResearchAndDevelopment: number;
  /** The tax report computation for `year` (annual workflow step 13). */
  taxAmounts: TaxAmounts;
};

/** An owner's ledger up to the end of a tax year, with the entities and sort codes it is read against. */
export type OwnerLedger = Pick<
  AnnualTaxData,
  | 'ledgerRecords'
  | 'ledgerByYear'
  | 'financialEntities'
  | 'financialEntitiesById'
  | 'sortCodes'
  | 'classificationTimeline'
>;

/**
 * Reads the owner's ledger from the start of the books up to the end of `year`, grouped by year,
 * with the financial entities and sort codes. The ledger query is scoped to `ownerId`. The entities
 * and sort codes are those of every business in the read scope: look an entity up by the id a
 * ledger record names, and a sort code by owner and key, never by iterating them as if they were
 * the owner's. Nothing here reads session settings, so it is safe for any owner in the read scope.
 * Pass the result to `loadAnnualTaxData` to share one read between readers of the same books.
 */
export async function loadOwnerLedger(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<OwnerLedger> {
  const fromDate = timelessDateFromParts(1990, 1, 1); // TODO: maybe take company init date as from date
  const toDate = endOfTimelessYear(year);
  const [ledgerRecords, financialEntities, sortCodes, classificationTimeline] = await Promise.all([
    // the report is per business: read that business's books, not the session's default owner
    injector.get(LedgerProvider).getLedgerRecordsByDates({ fromDate, toDate, ownerId }),
    injector.get(FinancialEntitiesProvider).getAllFinancialEntities(),
    injector.get(SortCodesProvider).getAllSortCodes(),
    injector.get(ClassificationHistoryProvider).getTimeline(),
  ]);

  const financialEntitiesById = new Map<string, IGetAllFinancialEntitiesResult>(
    financialEntities.map(entity => [entity.id, entity]),
  );

  const ledgerByYear = new Map<number, IGetLedgerRecordsByDatesResult[]>();
  for (const record of ledgerRecords) {
    const recordYear = getTimelessDateYear(record.invoice_date);
    const yearRecords = ledgerByYear.get(recordYear) ?? [];
    yearRecords.push(record);
    ledgerByYear.set(recordYear, yearRecords);
  }
  return {
    ledgerRecords,
    ledgerByYear,
    financialEntities,
    financialEntitiesById,
    sortCodes,
    classificationTimeline,
  };
}

/**
 * Loads a business's books up to the end of a tax year and runs the same P&L and tax computation
 * as the tax report. Shared by the annual reports built from those books (6111, 1214).
 *
 * Everything the computation depends on is read for `ownerId`, whichever business is the
 * session's active one: the ledger, the tax treatments of its sort codes, its admin context (tax
 * categories; `adminContext`, or read by `ownerId`), its corporate tax rates and its business
 * trips. Financial entities, sort code names and excluded tax categories are read over the whole
 * read scope and only matched by the ids the owner's ledger names. The result is therefore the
 * same for any business in the caller's read scope as when that business is the active one, with
 * one exception: `businessTripSummary` converts trip expenses with the currencies of the session's
 * admin context, so the excess trip expenses are only right when the active business has the same
 * local currency. A business without an admin context is refused.
 *
 * The year is not validated here: callers must check it (e.g. 2000–2100) before calling.
 */
export async function loadAnnualTaxData(
  injector: Injector,
  ownerId: string,
  year: number,
  /** The owner's ledger when the caller already read it (`loadOwnerLedger`), to read it once. */
  ledger?: OwnerLedger,
  /** The owner's admin context (tax categories), when the caller already read it */
  adminContext?: AdminContext,
): Promise<AnnualTaxData> {
  const {
    ledgerRecords,
    ledgerByYear,
    financialEntities,
    financialEntitiesById,
    sortCodes,
    classificationTimeline,
  } = ledger ?? (await loadOwnerLedger(injector, ownerId, year));

  // Tax adjustments use the same computation as the tax report (annual workflow step 13). R&D is
  // deducted over three years (section 20A), so it needs the two preceding years as well. All
  // three years are filled here, rather than relying on `calculateCumulativeRnDExpenses` caching
  // the years it computes into the map it is given.
  const yearsProfitLoss = profitLossByYears(
    ledgerRecords,
    financialEntitiesById,
    [year - 2, year - 1, year],
    classificationTimeline,
  );
  const decoratedLedgerByYear = new Map<number, DecoratedLedgerRecord[]>();
  const profitLossByYear = new Map<number, ProfitLossReportAmounts>();
  for (const [ledgerYear, { decoratedLedgerRecords, amounts }] of yearsProfitLoss) {
    decoratedLedgerByYear.set(ledgerYear, decoratedLedgerRecords);
    profitLossByYear.set(ledgerYear, amounts);
  }
  const { decoratedLedgerRecords, amounts: profitLoss } = yearsProfitLoss.get(year)!;
  const taxAmounts = await calculateYearTax(
    injector,
    year,
    decoratedLedgerByYear,
    profitLossByYear,
    adminContext,
    ownerId,
  );
  const { researchAndDevelopmentAddBack, taxableCumulativeResearchAndDevelopment } = taxAmounts;

  return {
    year,
    ownerId,
    ledgerRecords,
    ledgerByYear,
    financialEntities,
    financialEntitiesById,
    sortCodes,
    classificationTimeline,
    decoratedLedgerByYear,
    decoratedLedgerRecords,
    profitLoss,
    profitLossByYear,
    researchAndDevelopmentAddBack,
    taxableCumulativeResearchAndDevelopment,
    taxAmounts,
  };
}
