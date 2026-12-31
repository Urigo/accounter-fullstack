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
 * `getDepreciationReport` returns raw (unrounded) amounts, which the GraphQL field resolvers round.
 * Any other output should use `getRoundedDepreciationReport` (or `roundDepreciationReport`), which
 * rounds with the same helpers, or it will disagree with the screen by rounding.
 *
 * Rows and categories come in a fixed order (see `compareAssetRecords` and `compareCategories`),
 * and the totals are summed in that order, so every consumer sees the same rows and totals.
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

export type DepreciationReportOptionalAmountKey =
  (typeof DEPRECIATION_REPORT_OPTIONAL_AMOUNT_KEYS)[number];
export type DepreciationReportRequiredAmountKey =
  (typeof DEPRECIATION_REPORT_REQUIRED_AMOUNT_KEYS)[number];
type DepreciationReportAmountKey =
  DepreciationReportOptionalAmountKey | DepreciationReportRequiredAmountKey;

/** Every summed amount of a report row */
const DEPRECIATION_REPORT_AMOUNT_KEYS: readonly DepreciationReportAmountKey[] = [
  ...DEPRECIATION_REPORT_OPTIONAL_AMOUNT_KEYS,
  ...DEPRECIATION_REPORT_REQUIRED_AMOUNT_KEYS,
];

/** The raw (unrounded) amounts of an asset row, a category total or the grand total */
export type DepreciationReportAmounts = Record<DepreciationReportAmountKey, number>;

/** The amounts as the screen shows them: whole shekels, optional amounts null when 0 */
export type RoundedDepreciationReportAmounts = Record<
  DepreciationReportOptionalAmountKey,
  number | null
> &
  Record<DepreciationReportRequiredAmountKey, number>;

/**
 * Rounds to whole shekels after stripping the floating-point residue of the summing, so an exact
 * .5 that the float sum misses by a hair (2111.4999999999995) still rounds up (2112). Six decimals
 * are far below agorot, so this never double-rounds a real amount.
 *
 * Only the residue is stripped: halves still round as `Math.round` does, towards +∞, so -2.5
 * becomes -2.
 */
function roundToShekels(value: number): number {
  return Math.round(Number(value.toFixed(6)));
}

/** Rounds an amount shown as `Int!` (0 stays 0) */
export function roundReportAmount(value: number): number {
  return roundToShekels(value);
}

/** Rounds an amount shown as a nullable `Int`: a missing or 0 amount becomes null */
export function roundOptionalReportAmount(value?: number | null): number | null {
  return value ? roundToShekels(value) : null;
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

function sumAmounts(rows: readonly DepreciationReportAmounts[]): DepreciationReportAmounts {
  const total = emptyAmounts();
  for (const row of rows) {
    addToAmounts(total, row);
  }
  return total;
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
  /**
   * Internal, not on the schema: the cost each of `disposals` removed, by its ID, in the engine's
   * whole shekels. They add up to `reportYearDisposedCost`; the stored costs, rounded one by one,
   * may not.
   */
  disposedCostById: Record<string, number>;
  /**
   * Internal, not on the schema: nothing of the cost was left right after the last of `disposals`.
   * False when a later cost refund, not the disposal, removed the rest.
   */
  closedByDisposal: boolean;
  /** The year's cost refunds */
  costRefunds: IGetDepreciationDisposalsByIdsResult[];
};

/** A category total or the grand total, with raw amounts */
export type DepreciationReportSummaryRecord = DepreciationReportAmounts & { id: string };

export type DepreciationReportCategoryGroup = {
  id: string;
  category: IGetAllDepreciationCategoriesResult;
  /** Sorted by purchase date, then activation date, then ID */
  records: DepreciationReportAssetRecord[];
  summary: DepreciationReportSummaryRecord;
};

/** The report as the `depreciationReport` query returns it, before the field resolvers round it */
export type DepreciationReportData = {
  id: string;
  /**
   * Internal, not on the schema: the verified admin context owner, whose assets the report holds.
   * The report keeps only the assets this business owns (on top of row-level security, which may
   * let through other businesses the user belongs to), whatever `financialEntityId` the filter
   * names. Field resolvers that show the report's business (form 1342) load this one. It is the
   * single business the admin context resolves (with a multi-business scope, the primary business
   * if it is in scope, otherwise the first one), so the report covers one business at a time.
   */
  ownerId: string;
  /** Sorted by rate (highest first), then name, then ID */
  categories: DepreciationReportCategoryGroup[];
  summary: DepreciationReportSummaryRecord;
  year: number;
};

/** An asset row with its amounts rounded as the screen shows them */
export type RoundedDepreciationReportAssetRecord = Omit<
  DepreciationReportAssetRecord,
  DepreciationReportAmountKey
> &
  RoundedDepreciationReportAmounts;

/** A category total or the grand total, rounded as the screen shows it */
export type RoundedDepreciationReportSummaryRecord = RoundedDepreciationReportAmounts & {
  id: string;
};

export type RoundedDepreciationReportCategoryGroup = Omit<
  DepreciationReportCategoryGroup,
  'records' | 'summary'
> & {
  records: RoundedDepreciationReportAssetRecord[];
  summary: RoundedDepreciationReportSummaryRecord;
};

/** The report with every amount rounded as the screen shows it, in the same order */
export type RoundedDepreciationReportData = Omit<
  DepreciationReportData,
  'categories' | 'summary'
> & {
  categories: RoundedDepreciationReportCategoryGroup[];
  summary: RoundedDepreciationReportSummaryRecord;
};

/**
 * Rounds every asset row, category total and the grand total with `roundDepreciationReportAmounts`.
 * Totals are rounded from the raw totals, as the screen shows them, not summed from rounded rows.
 * Rates, dates, IDs, disposals and cost refunds are kept as they are.
 */
export function roundDepreciationReport(
  data: DepreciationReportData,
): RoundedDepreciationReportData {
  return {
    ...data,
    categories: data.categories.map(group => ({
      ...group,
      records: group.records.map(record => ({
        ...record,
        ...roundDepreciationReportAmounts(record),
      })),
      summary: { id: group.summary.id, ...roundDepreciationReportAmounts(group.summary) },
    })),
    summary: { id: data.summary.id, ...roundDepreciationReportAmounts(data.summary) },
  };
}

/* ------------------------------------ filters and validation ------------------------------------ */

const DEPRECIATION_REPORT_MIN_YEAR = 2000;
/** How many years past the current tenant year a report may be asked for */
const DEPRECIATION_REPORT_MAX_YEARS_AHEAD = 5;

/** The report's input, as the `DepreciationReportFilter` GraphQL input carries it */
export type DepreciationReportFilters = {
  year: number;
  /**
   * Only builds the report's IDs; it does not scope the data. The report holds the admin context
   * owner's assets only. Defaults to the admin context owner.
   */
  financialEntityId?: string | null;
};

/** Validated filters: a supported year and a resolved financial entity */
type ResolvedDepreciationReportFilters = {
  year: number;
  /** Only builds the report's IDs; the data is scoped to `ownerId` */
  financialEntityId: string;
  /** The verified admin context owner: the report keeps only the assets this business owns */
  ownerId: string;
};

/**
 * Throws (GraphQLError) unless `year` is a supported report year: 2000 up to five years past the
 * current tenant year
 */
function validateDepreciationReportYear(year: unknown): asserts year is number {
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
async function resolveDepreciationReportFilters(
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
  return { year, financialEntityId, ownerId };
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

/**
 * True when nothing of the asset's cost was left right after the year's last sale or write-off. A
 * refund from its refund date can remove the rest later in the year, and then the closing cost is 0
 * although the disposal was of a part only. (A refund from activation applies from the start of the
 * year, before any disposal.) Events of one day follow their IDs, as in the engine.
 */
function isClosedByDisposal({ closingCost, disposals, costRefunds }: AssetYearResult): boolean {
  const last = disposals.at(-1);
  return (
    last !== undefined &&
    closingCost === 0 &&
    !costRefunds.some(
      refund =>
        refund.mode === 'FROM_REFUND_DATE' &&
        refund.costReduction > 0 &&
        (refund.refundDate > last.disposalDate ||
          (refund.refundDate === last.disposalDate && refund.id.localeCompare(last.id) > 0)),
    )
  );
}

/** A category with a 0% rate holds assets that are not depreciated, such as trademarks */
function isDepreciated(category: Pick<IGetAllDepreciationCategoriesResult, 'percentage'>) {
  return Number(category.percentage) > 0;
}

/** Locale-independent string order, so the report order does not depend on the server's locale */
function compareStrings(a: string, b: string) {
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
}

/** Asset rows: by purchase date (as the screen sorts them), then activation date, then ID */
function compareAssetRecords(a: DepreciationReportAssetRecord, b: DepreciationReportAssetRecord) {
  return (
    compareStrings(a.purchaseDate, b.purchaseDate) ||
    compareStrings(a.activationDate, b.activationDate) ||
    compareStrings(a.id, b.id)
  );
}

/**
 * Categories: by rate, highest first, then name, then ID. Keeps the form 1342 group numbers stable
 * from year to year (computers at 33% before furniture at 12.5%, as in the accountant's template).
 */
function compareCategories(
  a: IGetAllDepreciationCategoriesResult,
  b: IGetAllDepreciationCategoriesResult,
) {
  return (
    Number(b.percentage) - Number(a.percentage) ||
    compareStrings(a.name, b.name) ||
    compareStrings(a.id, b.id)
  );
}

/**
 * Computes the depreciation report for already-validated filters. Amounts are raw. Only the
 * assets `ownerId` owns get rows: row-level security lets through every business the user is a
 * member of (an accountant with several clients), so it alone does not scope the report.
 *
 * Pass the operation's `context.injector`: the providers it reads are operation-scoped, so do not
 * call this outside a GraphQL operation.
 */
async function computeDepreciationReport(
  injector: Injector,
  { year, financialEntityId, ownerId }: ResolvedDepreciationReportFilters,
): Promise<DepreciationReportData> {
  const depreciationRecordsPromise = injector
    .get(DepreciationProvider)
    .getDepreciationRecordsByDates({
      fromDate: startOfTimelessYear(year),
      toDate: endOfTimelessYear(year),
      ownerId,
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
    { category: IGetAllDepreciationCategoriesResult; assets: DepreciationReportAssetRecord[] }
  >(
    depreciationCategories
      .filter(category => isDepreciated(category))
      .map(category => [category.id, { category, assets: [] }]),
  );

  // Another business's assets stay off the report. Filtered before any per-asset loading, so
  // their charges, transactions and disposals are not loaded either.
  const ownerRecords = depreciationRecords.filter(record => record.owner_id === ownerId);

  await Promise.all(
    ownerRecords.map(async record => {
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

      depreciationCategory.assets.push({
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
        disposedCostById: Object.fromEntries(
          yearResult.disposals.map(disposal => [disposal.id, disposal.disposedCost]),
        ),
        closedByDisposal: isClosedByDisposal(yearResult),
        costRefunds: disposals.filter(disposal => yearRefundIds.has(disposal.id)),
      });
    }),
  );

  // The rows above arrive in whatever order their loads finish. Sort before summing, so the order
  // and the floating-point totals are the same on every run.
  const categories: DepreciationReportCategoryGroup[] = Array.from(categoryMap.values())
    .sort((a, b) => compareCategories(a.category, b.category))
    .map(({ category, assets }) => {
      const records = assets.sort(compareAssetRecords);
      const id = `${financialEntityId}-${category.id}-${year}`;
      return { id, category, records, summary: { id, ...sumAmounts(records) } };
    });

  return {
    id: `${financialEntityId}-${year}`,
    ownerId,
    categories,
    summary: {
      id: `${financialEntityId}-${year}`,
      ...sumAmounts(categories.map(category => category.summary)),
    },
    year,
  };
}

/**
 * The `depreciationReport` query outside GraphQL: validates the filters (as the query does),
 * defaults the financial entity to the admin context owner and computes the report, with raw
 * amounts. Throws GraphQLError on missing or invalid filters.
 *
 * Pass the operation's `context.injector`: the providers it reads are operation-scoped, so do not
 * call this outside a GraphQL operation.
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

/**
 * `getDepreciationReport`, with every amount rounded as the screen shows it. Use this for any
 * output other than the GraphQL query (form 1342, XLSX).
 *
 * Pass the operation's `context.injector`: the providers it reads are operation-scoped, so do not
 * call this outside a GraphQL operation.
 */
export async function getRoundedDepreciationReport(
  injector: Injector,
  filters?: DepreciationReportFilters | null,
): Promise<RoundedDepreciationReportData> {
  return roundDepreciationReport(await getDepreciationReport(injector, filters));
}
