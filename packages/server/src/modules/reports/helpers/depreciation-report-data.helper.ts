import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import {
  currentTenantYear,
  endOfTimelessYear,
  startOfTimelessYear,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { getChargeTransactionsMeta } from '../../charges/helpers/common.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import {
  calculateAssetYear,
  type AssetDepreciationInput,
  type AssetYearResult,
} from '../../depreciation/helpers/asset-depreciation.helper.js';
import {
  loadAssetInput,
  loadDisposalInputs,
} from '../../depreciation/helpers/depreciation-disposals.helper.js';
import { DepreciationCategoriesProvider } from '../../depreciation/providers/depreciation-categories.provider.js';
import { DepreciationDisposalsProvider } from '../../depreciation/providers/depreciation-disposals.provider.js';
import { DepreciationProvider } from '../../depreciation/providers/depreciation.provider.js';
import type {
  IGetAllDepreciationCategoriesResult,
  IGetDepreciationDisposalsByIdsResult,
} from '../../depreciation/types.js';

/*
 * The depreciation report, computed outside the GraphQL resolver chain so that other consumers
 * (the form 1342 mapping, the server-side XLSX export) work from the same data as the screen.
 *
 * Amounts here are raw (unrounded). The screen shows them through `roundDepreciationReportAmounts`
 * (or the two single-value helpers it is built from); any other output must do the same, or it will
 * disagree with the screen by rounding.
 */

/* ---------------------------------- amounts and rounding ---------------------------------- */

/** Amounts the schema exposes as nullable `Int`: 0 is shown as empty (null) */
export const DEPRECIATION_REPORT_OPTIONAL_AMOUNT_KEYS = [
  'originalCost',
  'reportYearDelta',
  'reportYearDisposedCost',
  'reportYearRefundedCost',
  'reportYearDisposedDepreciation',
  'reportYearDepreciationCorrection',
  'reportYearDisposalProceeds',
  'reportYearDisposalGainLoss',
] as const;

/** Amounts the schema exposes as non-null `Int!`: 0 is shown as 0 */
export const DEPRECIATION_REPORT_REQUIRED_AMOUNT_KEYS = [
  'totalDepreciableCosts',
  'reportYearClaimedDepreciation',
  'pastYearsAccumulatedDepreciation',
  'totalDepreciation',
  'netValue',
] as const;

/** Every summed amount of a report row, in the column order of the report */
export const DEPRECIATION_REPORT_AMOUNT_KEYS = [
  'originalCost',
  'reportYearDelta',
  'reportYearDisposedCost',
  'reportYearRefundedCost',
  'totalDepreciableCosts',
  'reportYearClaimedDepreciation',
  'pastYearsAccumulatedDepreciation',
  'reportYearDisposedDepreciation',
  'reportYearDepreciationCorrection',
  'totalDepreciation',
  'netValue',
  'reportYearDisposalProceeds',
  'reportYearDisposalGainLoss',
] as const;

export type DepreciationReportOptionalAmountKey =
  (typeof DEPRECIATION_REPORT_OPTIONAL_AMOUNT_KEYS)[number];
export type DepreciationReportRequiredAmountKey =
  (typeof DEPRECIATION_REPORT_REQUIRED_AMOUNT_KEYS)[number];
export type DepreciationReportAmountKey = (typeof DEPRECIATION_REPORT_AMOUNT_KEYS)[number];

/** The raw (unrounded) amounts of an asset row, a category total or the grand total */
export type DepreciationReportAmounts = Record<DepreciationReportAmountKey, number>;

/** The amounts as the screen shows them: whole shekels, optional amounts null when 0 */
export type RoundedDepreciationReportAmounts = Record<
  DepreciationReportOptionalAmountKey,
  number | null
> &
  Record<DepreciationReportRequiredAmountKey, number>;

/** Rounds an amount shown as `Int!` (0 stays 0) */
export function roundReportAmount(value: number): number {
  return Math.round(value);
}

/** Rounds an amount shown as a nullable `Int`: a missing or 0 amount becomes null */
export function roundOptionalReportAmount(value?: number | null): number | null {
  return value ? Math.round(value) : null;
}

/** All the amounts of a row, rounded exactly as the GraphQL fields (and so the screen) show them */
export function roundDepreciationReportAmounts(
  amounts: DepreciationReportAmounts,
): RoundedDepreciationReportAmounts {
  const rounded = {} as RoundedDepreciationReportAmounts;
  for (const key of DEPRECIATION_REPORT_OPTIONAL_AMOUNT_KEYS) {
    rounded[key] = roundOptionalReportAmount(amounts[key]);
  }
  for (const key of DEPRECIATION_REPORT_REQUIRED_AMOUNT_KEYS) {
    rounded[key] = roundReportAmount(amounts[key]);
  }
  return rounded;
}

function emptyAmounts(): DepreciationReportAmounts {
  return Object.fromEntries(
    DEPRECIATION_REPORT_AMOUNT_KEYS.map(key => [key, 0]),
  ) as DepreciationReportAmounts;
}

function addToAmounts(total: DepreciationReportAmounts, amounts: DepreciationReportAmounts) {
  for (const key of DEPRECIATION_REPORT_AMOUNT_KEYS) {
    total[key] += amounts[key];
  }
}

/* --------------------------------------- report shape --------------------------------------- */

/** One asset's row, with raw amounts */
export type DepreciationReportAssetRecord = DepreciationReportAmounts & {
  id: string;
  chargeId: string;
  description?: string;
  purchaseDate: TimelessDateString;
  activationDate: TimelessDateString;
  statutoryDepreciationRate: number;
  claimedDepreciationRate: number;
  disposalDate?: TimelessDateString;
  /** The year's sales and write-offs */
  disposals: IGetDepreciationDisposalsByIdsResult[];
  /** The year's cost refunds */
  costRefunds: IGetDepreciationDisposalsByIdsResult[];
};

/** A category total or the grand total, with raw amounts */
export type DepreciationReportSummaryRecord = DepreciationReportAmounts & { id: string };

export type DepreciationReportCategoryGroup = {
  id: string;
  category: IGetAllDepreciationCategoriesResult;
  records: DepreciationReportAssetRecord[];
  summary: DepreciationReportSummaryRecord;
};

/** The report as the `depreciationReport` query returns it, before the field resolvers round it */
export type DepreciationReportData = {
  id: string;
  categories: DepreciationReportCategoryGroup[];
  summary: DepreciationReportSummaryRecord;
  year: number;
};

/* ------------------------------------ filters and validation ------------------------------------ */

export const DEPRECIATION_REPORT_MIN_YEAR = 2000;
/** How many years past the current tenant year a report may be asked for */
export const DEPRECIATION_REPORT_MAX_YEARS_AHEAD = 5;

/** The report's input, as the `DepreciationReportFilter` GraphQL input carries it */
export type DepreciationReportFilters = {
  year: number;
  financialEntityId?: string | null;
};

/** Validated filters: a supported year and a resolved financial entity */
export type ResolvedDepreciationReportFilters = {
  year: number;
  financialEntityId: string;
};

/**
 * Throws (GraphQLError) unless `year` is a supported report year: 2000 up to five years past the
 * current tenant year
 */
export function validateDepreciationReportYear(year: unknown): asserts year is number {
  if (!year) {
    throw new GraphQLError('Year filter is required');
  }
  if (
    typeof year !== 'number' ||
    year < DEPRECIATION_REPORT_MIN_YEAR ||
    year > currentTenantYear() + DEPRECIATION_REPORT_MAX_YEARS_AHEAD
  ) {
    throw new GraphQLError('Invalid year provided');
  }
}

/**
 * Validates the filters and resolves the financial entity, which defaults to the admin context
 * owner. Throws GraphQLError on missing or invalid filters.
 */
export async function resolveDepreciationReportFilters(
  injector: Injector,
  filters?: DepreciationReportFilters | null,
): Promise<ResolvedDepreciationReportFilters> {
  if (!filters) {
    throw new GraphQLError('No filters provided');
  }
  const { year, financialEntityId: rawFinancialEntityId } = filters;
  validateDepreciationReportYear(year);

  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const financialEntityId = rawFinancialEntityId ?? ownerId;
  if (!financialEntityId) {
    throw new GraphQLError('Unable to resolve financial entity ID');
  }
  return { year, financialEntityId };
}

/* ---------------------------------------- computation ---------------------------------------- */

/**
 * True when an asset with a cost was closed by its events (fully disposed of or refunded) before
 * the year started, so it had nothing on the books during the year and gets no row. An asset
 * without a cost (a missing amount) is not closed: its zero row is the cue to fill it in.
 */
function isClosedBeforeYear(
  asset: AssetDepreciationInput,
  events: readonly Pick<IGetDepreciationDisposalsByIdsResult, 'disposal_date'>[],
  yearStart: TimelessDateString,
  yearResult: AssetYearResult,
) {
  return (
    asset.cost > 0 &&
    events.some(event => event.disposal_date < yearStart) &&
    yearResult.openingCost === 0 &&
    yearResult.additions === 0 &&
    yearResult.disposals.length === 0 &&
    yearResult.costRefunds.length === 0 &&
    yearResult.openingAccumulatedDepreciation === 0 &&
    yearResult.closingAccumulatedDepreciation === 0
  );
}

/** A category with a 0% rate holds assets that are not depreciated, such as trademarks */
function isDepreciated(category: Pick<IGetAllDepreciationCategoriesResult, 'percentage'>) {
  return Number(category.percentage) > 0;
}

/**
 * Computes the depreciation report for already-validated filters (see
 * `resolveDepreciationReportFilters`). Amounts are raw; round them with
 * `roundDepreciationReportAmounts` before showing them.
 */
export async function computeDepreciationReport(
  injector: Injector,
  { year, financialEntityId }: ResolvedDepreciationReportFilters,
): Promise<DepreciationReportData> {
  const depreciationRecordsPromise = injector
    .get(DepreciationProvider)
    .getDepreciationRecordsByDates({
      fromDate: startOfTimelessYear(year),
      toDate: endOfTimelessYear(year),
    });
  const depreciationCategoriesPromise = injector
    .get(DepreciationCategoriesProvider)
    .getAllDepreciationCategories();

  const [depreciationRecords, depreciationCategories] = await Promise.all([
    depreciationRecordsPromise,
    depreciationCategoriesPromise,
  ]);

  // Assets in categories that are not depreciated (0%) stay off the report: no rows, no totals
  const notDepreciatedCategoryIds = new Set(
    depreciationCategories
      .filter(category => !isDepreciated(category))
      .map(category => category.id),
  );
  const categoryMap = new Map<
    string,
    {
      category: IGetAllDepreciationCategoriesResult;
      assets: DepreciationReportAssetRecord[];
      summary: DepreciationReportAmounts;
    }
  >(
    depreciationCategories
      .filter(category => isDepreciated(category))
      .map(category => [category.id, { category, assets: [], summary: emptyAmounts() }]),
  );

  await Promise.all(
    depreciationRecords.map(async record => {
      if (notDepreciatedCategoryIds.has(record.category)) {
        return;
      }
      const depreciationCategory = categoryMap.get(record.category);
      if (!depreciationCategory) {
        console.error('No depreciation category for depreciation record', record);
        return;
      }

      const [charge, { transactionsMinDebitDate }, disposals, asset] = await Promise.all([
        injector.get(ChargesProvider).getChargeByIdLoader.load(record.charge_id),
        getChargeTransactionsMeta(record.charge_id, injector),
        injector
          .get(DepreciationDisposalsProvider)
          .getDisposalsByDepreciationIdLoader.load(record.id),
        // the cost basis in the local currency: a foreign-currency asset is converted
        loadAssetInput(injector, record, depreciationCategory.category),
      ]);
      if (!charge || charge instanceof Error) {
        console.error('No charge for depreciation record', record);
        return;
      }

      const yearResult = calculateAssetYear(
        asset,
        await loadDisposalInputs(injector, record, disposals),
        year,
      );
      if (isClosedBeforeYear(asset, disposals, startOfTimelessYear(year), yearResult)) {
        return;
      }
      const yearDisposalIds = new Set(yearResult.disposals.map(disposal => disposal.id));
      const yearRefundIds = new Set(yearResult.costRefunds.map(refund => refund.id));
      const fullyDisposed = yearResult.closingCost === 0 && yearResult.disposals.length > 0;

      const assetRecord: DepreciationReportAssetRecord = {
        id: record.id,
        chargeId: record.charge_id,
        description: charge.user_description ?? undefined,
        purchaseDate: transactionsMinDebitDate ?? record.activation_date,
        activationDate: record.activation_date,
        originalCost: yearResult.openingCost,
        reportYearDelta: yearResult.additions,
        reportYearDisposedCost: yearResult.disposedCost,
        reportYearRefundedCost: yearResult.refundedCost,
        totalDepreciableCosts: yearResult.closingCost,
        statutoryDepreciationRate: Number(depreciationCategory.category.percentage),
        claimedDepreciationRate: yearResult.yearlyDepreciationRate,
        reportYearClaimedDepreciation: yearResult.yearDepreciation,
        pastYearsAccumulatedDepreciation: yearResult.openingAccumulatedDepreciation,
        reportYearDisposedDepreciation: yearResult.disposedAccumulatedDepreciation,
        reportYearDepreciationCorrection: yearResult.depreciationCorrection,
        totalDepreciation: yearResult.closingAccumulatedDepreciation,
        netValue: yearResult.netBookValue,
        reportYearDisposalProceeds: yearResult.disposals.reduce(
          (sum, disposal) => sum + disposal.proceeds,
          0,
        ),
        reportYearDisposalGainLoss: yearResult.disposals.reduce(
          (sum, disposal) => sum + disposal.gainLoss,
          0,
        ),
        disposalDate: fullyDisposed ? yearResult.disposals.at(-1)?.disposalDate : undefined,
        disposals: disposals.filter(disposal => yearDisposalIds.has(disposal.id)),
        costRefunds: disposals.filter(disposal => yearRefundIds.has(disposal.id)),
      };

      depreciationCategory.assets.push(assetRecord);
      addToAmounts(depreciationCategory.summary, assetRecord);
    }),
  );

  const summary = emptyAmounts();

  const categories = Array.from(categoryMap.values()).map(category => {
    addToAmounts(summary, category.summary);
    return {
      id: `${financialEntityId}-${category.category.id}-${year}`,
      category: category.category,
      records: category.assets,
      summary: {
        id: `${financialEntityId}-${category.category.id}-${year}`,
        ...category.summary,
      },
    };
  });

  return {
    id: `${financialEntityId}-${year}`,
    categories,
    summary: {
      id: `${financialEntityId}-${year}`,
      ...summary,
    },
    year,
  };
}

/**
 * The `depreciationReport` query outside GraphQL: validates the filters, defaults the financial
 * entity to the admin context owner and computes the report. Throws GraphQLError on bad filters.
 */
export async function getDepreciationReport(
  injector: Injector,
  filters?: DepreciationReportFilters | null,
): Promise<DepreciationReportData> {
  return computeDepreciationReport(
    injector,
    await resolveDepreciationReportFilters(injector, filters),
  );
}
