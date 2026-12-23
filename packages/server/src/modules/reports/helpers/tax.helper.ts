import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import { businessTripSummary } from '../../business-trips/resolvers/business-trip-summary.resolver.js';
import { BusinessTripProto } from '../../business-trips/types.js';
import { CorporateTaxesProvider } from '../../corporate-taxes/providers/corporate-taxes.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import {
  getSortCodeTaxTreatments,
  type SortCodeTaxTreatments,
} from '../../sort-codes/helpers/tax-treatment.helper.js';
import type { CommentaryProto } from '../types.js';
import {
  amountByFinancialEntityIdAndSortCodeValidations,
  FilteringOptions,
  recordsByFinancialEntityIdAndSortCodeValidations,
} from './misc.helper.js';
import { DecoratedLedgerRecord, getProfitLossReportAmounts } from './profit-and-loss.helper.js';

/**
 * First tax year that keeps reserves (the sort codes with the `RESERVES` tax treatment, 931 in the
 * standard chart) out of R&D for tax (#5088). Earlier years were filed with them inside R&D, so they
 * keep that treatment, including their share of the section 20A spread in the following years, to
 * match what was filed.
 */
const RESERVES_RND_CUTOVER_YEAR = 2025;

type ProfitLossReportAmounts = ReturnType<typeof getProfitLossReportAmounts>;

/**
 * R&D of `year` for the tax computation. Reserves (`reservesSortCodes`) are part of R&D in the P&L,
 * but from {@link RESERVES_RND_CUTOVER_YEAR} on, tax adjusts them once, as reserves (6111 line 150),
 * and never through the section 20A spread. With no reserves sort code, R&D for tax is the P&L's.
 */
export function researchAndDevelopmentForTax(
  researchAndDevelopment: CommentaryProto,
  year: number,
  reservesSortCodes: ReadonlySet<number>,
): CommentaryProto {
  if (year < RESERVES_RND_CUTOVER_YEAR || reservesSortCodes.size === 0) {
    return researchAndDevelopment;
  }
  const records = researchAndDevelopment.records.filter(
    record => !reservesSortCodes.has(record.sortCode),
  );
  return {
    amount: records.reduce((sum, record) => sum + record.amount, 0),
    records,
  };
}

/**
 * The tax computation of `year`, shared by the tax report, the tax-expense charge and 6111 so they
 * always agree. `decoratedLedgerByYear` must hold `year` and the two years before it (section 20A).
 */
export async function calculateYearTax(
  injector: Injector,
  year: number,
  decoratedLedgerByYear: Map<number, DecoratedLedgerRecord[]>,
  profitLossByYear: Map<number, ProfitLossReportAmounts> = new Map(),
  /** The reported business's admin context; defaults to the logged-in one */
  adminContext?: AdminContext,
  /** The reported business, whose sort codes the computation reads; defaults to the logged-in one */
  ownerId?: string,
) {
  const decoratedLedgerRecords = decoratedLedgerByYear.get(year) ?? [];
  const profitAndLoss = profitLossByYear.getOrInsertComputed(year, () =>
    getProfitLossReportAmounts(decoratedLedgerRecords),
  );

  // the reported business's own sort codes, like its tax categories
  const sortCodeTaxTreatments = await getSortCodeTaxTreatments(injector, ownerId);

  const researchAndDevelopment = researchAndDevelopmentForTax(
    profitAndLoss.researchAndDevelopmentExpenses,
    year,
    sortCodeTaxTreatments.RESERVES,
  );
  const researchAndDevelopmentAddBack = researchAndDevelopment.amount * -1;
  const taxableCumulativeResearchAndDevelopment =
    calculateCumulativeRnDExpenses(
      year,
      decoratedLedgerByYear,
      sortCodeTaxTreatments.RESERVES,
      profitLossByYear,
    ) / 3;

  const taxAmounts = await calculateTaxAmounts(
    injector,
    year,
    decoratedLedgerRecords,
    researchAndDevelopmentAddBack,
    taxableCumulativeResearchAndDevelopment,
    profitAndLoss.profitBeforeTax.amount,
    sortCodeTaxTreatments,
    adminContext,
  );

  return {
    profitAndLoss,
    /** R&D for tax, as booked (negative); the tax report lists its records */
    researchAndDevelopment,
    researchAndDevelopmentAddBack,
    taxableCumulativeResearchAndDevelopment,
    ...taxAmounts,
  };
}

export async function calculateTaxAmounts(
  injector: Injector,
  year: number,
  decoratedLedgerRecords: DecoratedLedgerRecord[],
  yearlyResearchAndDevelopmentExpensesAmount: number,
  threeYearsResearchAndDevelopmentExpensesForTax: number,
  profitBeforeTaxAmount: number,
  /** the tax treatments of the owner's sort codes; read from the owner's sort codes when omitted */
  sortCodeTaxTreatments?: SortCodeTaxTreatments,
  /** The reported business's admin context; defaults to the logged-in one */
  adminContext?: AdminContext,
) {
  const {
    RESERVES: reservesSortCodes,
    NONTAXABLE_LINKAGE: nontaxableLinkageSortCodes,
    REGULAR_RATE_INCOME: regularRateIncomeSortCodes,
    BUSINESS_TRIPS: businessTripsSortCodes,
    NON_DEDUCTIBLE_RND: nonDeductibleRndSortCodes,
  } = sortCodeTaxTreatments ?? (await getSortCodeTaxTreatments(injector));

  const {
    general: {
      taxCategories: {
        fineTaxCategoryId,
        untaxableGiftsTaxCategoryId,
        salaryExcessExpensesTaxCategoryId,
        donationsTaxCategoryId,
      },
    },
    foreignSecurities: { taxCategories: securitiesTaxCategories },
  } = adminContext ?? (await injector.get(AdminContextProvider).getVerifiedAdminContext());

  const taxRateVariablesPromise = injector
    .get(CorporateTaxesProvider)
    .getCorporateTaxesByDateLoader.load(`${year}-01-01` as TimelessDateString);
  const businessTripsPromise = injector
    .get(BusinessTripsProvider)
    .getBusinessTripsByDates({
      fromDate: `${year}-01-01` as TimelessDateString,
      toDate: `${year}-12-31` as TimelessDateString,
    })
    .then(
      async businessTrips =>
        await Promise.all(
          businessTrips.map(trip => businessTripSummary(injector, trip as BusinessTripProto)),
        ),
    );
  const [taxRateVariables, businessTrips] = await Promise.all([
    taxRateVariablesPromise,
    businessTripsPromise,
  ]);

  if (!taxRateVariables) {
    throw new GraphQLError('No tax rate for year');
  }

  const excludedTaxCategories = await injector
    .get(TaxCategoriesProvider)
    .getAllTaxCategories()
    .then(res => res.filter(tc => !!tc.tax_excluded).map(tc => tc.id));

  const untaxableGiftsFilter: FilteringOptions = {
    rule: taxCategoryId => taxCategoryId === untaxableGiftsTaxCategoryId,
    negate: true,
  };
  const finesFilter: FilteringOptions = {
    rule: taxCategoryId => taxCategoryId === fineTaxCategoryId,
    negate: true,
  };
  // Donations (6111 line 183): not a deductible expense, they earn a section 46 credit instead.
  // Until that credit is computed they stay out of taxable income, which taxes them as if
  // deducted; adding them back without the credit would overstate the tax by about rate × amount
  const donationsFilter: FilteringOptions = {
    rule: taxCategoryId => !!donationsTaxCategoryId && taxCategoryId === donationsTaxCategoryId,
    negate: true,
  };
  const reservesFilter: FilteringOptions = {
    rule: (financialEntityId, sortCode) =>
      reservesSortCodes.has(sortCode) && !excludedTaxCategories.includes(financialEntityId),
    negate: true,
  };
  const nontaxableLinkageFilter: FilteringOptions = {
    rule: (financialEntityId, sortCode) =>
      nontaxableLinkageSortCodes.has(sortCode) && excludedTaxCategories.includes(financialEntityId),
    negate: true,
  };
  // The unrealized gain or loss of the year-end securities fair value charge (and its reversal at
  // the start of the next year) is in the books but not in taxable income: securities are taxed
  // when sold, on their cost. So is the year-end currency revaluation of the securities holding
  // accounts, and its reversal by a later year's revaluation
  const securitiesFairValueTaxCategoryIds = new Set(
    [
      securitiesTaxCategories.FOREIGN_SECURITIES_FAIR_VALUE_GAIN,
      securitiesTaxCategories.FOREIGN_SECURITIES_FAIR_VALUE_LOSS,
      securitiesTaxCategories.FOREIGN_SECURITIES_EXCHANGE_REVALUATION,
    ].filter(Boolean),
  );
  // Income under the REGULAR_RATE_INCOME sort codes (991 in the standard chart, e.g. capital gains
  // on fixed assets) is taxed at the regular rate (`original_tax_rate`), never at the possibly
  // reduced `tax_rate` the rest of the income gets. The unrealized securities amounts above are
  // not income of either rate, so they are left out here: `securitiesFairValue` takes them out of
  // the profit, and counting them here too would move them into the income taxed at `tax_rate`
  const specialTaxableIncomeFilter: FilteringOptions = {
    rule: (taxCategoryId, sortCode) =>
      regularRateIncomeSortCodes.has(sortCode) &&
      !securitiesFairValueTaxCategoryIds.has(taxCategoryId),
    negate: false,
  };
  const securitiesFairValueFilter: FilteringOptions = {
    rule: taxCategoryId => securitiesFairValueTaxCategoryIds.has(taxCategoryId),
    negate: true,
  };
  const [
    untaxableGifts,
    fines,
    reserves,
    nontaxableLinkage,
    specialTaxableIncome,
    securitiesFairValue,
    donations,
  ] = recordsByFinancialEntityIdAndSortCodeValidations(decoratedLedgerRecords, [
    untaxableGiftsFilter,
    finesFilter,
    reservesFilter,
    nontaxableLinkageFilter,
    specialTaxableIncomeFilter,
    securitiesFairValueFilter,
    donationsFilter,
  ]);

  let businessTripsExcessExpensesAmount = 0;
  businessTrips.map(summary => {
    const amount = summary.rows.find(row => row.type === 'TOTAL')?.excessExpenditure?.raw ?? 0;
    businessTripsExcessExpensesAmount += amount;
  });

  const businessTripsExcludedFilter: FilteringOptions = {
    rule: (financialEntityId: string, sortCode: number) => {
      return (
        businessTripsSortCodes.has(sortCode) && excludedTaxCategories.includes(financialEntityId)
      );
    },
    negate: true,
  };
  const salaryExcessExpensesFilter: FilteringOptions = {
    rule: financialEntityId => financialEntityId === salaryExcessExpensesTaxCategoryId,
    negate: true,
  };
  const yearlyRndExcludedRndFilter: FilteringOptions = {
    rule: (financialEntityId: string, sortCode: number) => {
      return (
        nonDeductibleRndSortCodes.has(sortCode) && excludedTaxCategories.includes(financialEntityId)
      );
    },
    negate: true,
  };
  const [businessTripsExcludedAmount, salaryExcessExpensesAmount, yearlyRndExcludedRnd] =
    amountByFinancialEntityIdAndSortCodeValidations(decoratedLedgerRecords, [
      businessTripsExcludedFilter,
      salaryExcessExpensesFilter,
      yearlyRndExcludedRndFilter,
    ]);

  businessTripsExcessExpensesAmount += businessTripsExcludedAmount;

  const researchAndDevelopmentExpensesForTax =
    threeYearsResearchAndDevelopmentExpensesForTax + yearlyRndExcludedRnd;

  const taxableIncomeAmount =
    profitBeforeTaxAmount +
    yearlyResearchAndDevelopmentExpensesAmount +
    fines.amount +
    untaxableGifts.amount +
    businessTripsExcessExpensesAmount +
    salaryExcessExpensesAmount +
    reserves.amount +
    nontaxableLinkage.amount +
    securitiesFairValue.amount +
    researchAndDevelopmentExpensesForTax -
    specialTaxableIncome.amount;

  // `tax_rate` is the rate of the year's income outside the REGULAR_RATE_INCOME sort codes: the
  // preferred rate for a business under a tax incentive regime, otherwise the regular rate
  const taxRate = Number(taxRateVariables.tax_rate) / 100;

  // `original_tax_rate` is the regular (non-preferred) rate. It is the rate of the
  // REGULAR_RATE_INCOME income, and is returned as `specialTaxRate` (the name the report, the GraphQL field and the
  // client already use for the rate of that "special" income)
  const regularTaxRate = Number(taxRateVariables.original_tax_rate) / 100;

  const currentTax = computeCurrentTax({
    taxableIncomeAmount,
    taxRate,
    specialTaxableIncomeAmount: specialTaxableIncome.amount,
    specialTaxRate: regularTaxRate,
  });

  return {
    researchAndDevelopmentExpensesForTax,
    fines,
    untaxableGifts,
    donations,
    businessTripsExcessExpensesAmount,
    salaryExcessExpensesAmount,
    reserves,
    nontaxableLinkage,
    securitiesFairValue,
    taxableIncomeAmount,
    taxRate,
    specialTaxableIncome,
    specialTaxRate: regularTaxRate,
    ...currentTax,
  };
}

/**
 * The bodies of income a year's tax is computed on. When the two rates differ, the income outside
 * the REGULAR_RATE_INCOME sort codes (`PREFERRED_RATE`) and the income under them (`REGULAR_RATE`)
 * are settled apart; with one rate there is nothing to keep apart, and the year has one basket,
 * `ALL`.
 */
export type TaxBasketKey = 'ALL' | 'PREFERRED_RATE' | 'REGULAR_RATE';

export type TaxBasket = {
  basket: TaxBasketKey;
  /** The basket's taxable income; negative in a loss */
  income: number;
  rate: number;
  /** The tax on the basket's income; 0 in a loss */
  tax: number;
  /** The basket's loss as a positive amount, or 0 */
  loss: number;
  /** The tax the loss will save once income of the same basket absorbs it: `loss` × `rate` */
  lossTax: number;
};

function taxBasket(basket: TaxBasketKey, income: number, rate: number): TaxBasket {
  const loss = Math.max(0, -income);
  return { basket, income, rate, tax: Math.max(0, income) * rate, loss, lossTax: loss * rate };
}

/**
 * Current tax for the year, from the taxable income outside the REGULAR_RATE_INCOME sort codes (991
 * in the standard chart; taxed at `taxRate`, the year's possibly preferred rate) and the income
 * under them (taxed at `specialTaxRate`, which callers pass the regular, non-preferred rate:
 * `original_tax_rate`).
 *
 * When the two rates differ, each income is a basket of its own: its tax is its rate on its profit,
 * and its loss offsets nothing of the other basket, neither its income nor its tax. The loss stays
 * in its basket, to be carried forward against that basket's income (the accountant's ruling on
 * the loss-offset order between two tax rates). With one rate, the two are one income, as a single
 * rate makes no difference between them.
 *
 * - `taxBaskets`: the baskets with their income, tax and loss.
 * - `currentTaxExpense`: the tax of the year, before any carried loss is used (see
 *   `computeDeferredTax`); never negative.
 * - `taxableLoss`: the year's losses over its baskets, as a positive amount, or 0.
 * - `taxableIncomeLoss` / `specialTaxableIncomeLoss`: the loss of each income, or 0. With one rate
 *   the single loss is reported as `taxableIncomeLoss`.
 * - `mixedRateLoss`: the rates differ, and one basket is in a loss while the other has a profit, so
 *   the year has both a tax and a loss to carry forward.
 */
export function computeCurrentTax({
  taxableIncomeAmount,
  taxRate,
  specialTaxableIncomeAmount,
  specialTaxRate,
}: {
  taxableIncomeAmount: number;
  taxRate: number;
  specialTaxableIncomeAmount: number;
  specialTaxRate: number;
}) {
  const separateBaskets = taxRate !== specialTaxRate;
  const taxBaskets: TaxBasket[] = separateBaskets
    ? [
        taxBasket('PREFERRED_RATE', taxableIncomeAmount, taxRate),
        taxBasket('REGULAR_RATE', specialTaxableIncomeAmount, specialTaxRate),
      ]
    : [taxBasket('ALL', taxableIncomeAmount + specialTaxableIncomeAmount, taxRate)];

  const lossOf = (key: TaxBasketKey) => taxBaskets.find(({ basket }) => basket === key)?.loss ?? 0;

  return {
    taxBaskets,
    currentTaxExpense: taxBaskets.reduce((total, { tax }) => total + tax, 0),
    taxableLoss: taxBaskets.reduce((total, { loss }) => total + loss, 0),
    taxableIncomeLoss: lossOf('PREFERRED_RATE') + lossOf('ALL'),
    specialTaxableIncomeLoss: lossOf('REGULAR_RATE'),
    mixedRateLoss:
      separateBaskets &&
      taxBaskets.some(({ loss }) => loss > 0) &&
      taxBaskets.some(({ tax }) => tax > 0),
  };
}

/** A deferred tax asset balance, or a movement on it, by the basket whose loss it stands for */
export type DeferredTaxByBasket = Partial<Record<TaxBasketKey, number>>;

/**
 * Splits the year's tax between current tax and the deferred tax asset of carried tax losses.
 *
 * - A basket in a loss books no current tax and creates a deferred tax asset of the tax its loss
 *   will save (`lossTax`), under the basket's own key.
 * - A basket with a profit uses the asset carried in from earlier years (`openingDeferredTaxAsset`),
 *   up to the basket's tax: the carried loss lowers the current tax by the amount used, and that
 *   amount is booked as deferred tax expense instead, so the year's total tax expense stays the
 *   year's tax.
 *
 * A basket's tax uses the asset of its own basket first, then the `ALL` asset: the one booked in
 * years the business had one rate, and by the charges generated before baskets were kept apart.
 * The asset of another basket is never used. In a year with one rate (the `ALL` basket), nothing
 * keeps the assets apart, so the year uses all of them.
 *
 * The asset is used at the amount it was booked at; a change in the tax rate between the loss year
 * and the year that uses it is not adjusted for.
 */
export function computeDeferredTax({
  taxBaskets,
  openingDeferredTaxAsset,
}: {
  taxBaskets: readonly Pick<TaxBasket, 'basket' | 'tax' | 'lossTax'>[];
  openingDeferredTaxAsset: DeferredTaxByBasket;
}) {
  // the deferred amounts are booked to the cent, so that no residue is left on the asset
  const toCents = (amount: number) => Math.round(amount * 100) / 100;
  const add = (totals: DeferredTaxByBasket, key: TaxBasketKey, amount: number) => {
    if (amount > 0) {
      totals[key] = toCents((totals[key] ?? 0) + amount);
    }
  };

  // a credit balance on the asset is not an asset to use
  const left: DeferredTaxByBasket = {};
  for (const key of ['ALL', 'PREFERRED_RATE', 'REGULAR_RATE'] as const) {
    left[key] = Math.max(0, openingDeferredTaxAsset[key] ?? 0);
  }

  const deferredTaxAssetCreated: DeferredTaxByBasket = {};
  const deferredTaxAssetUtilized: DeferredTaxByBasket = {};
  let tax = 0;
  let utilized = 0;
  for (const { basket, tax: basketTax, lossTax } of taxBaskets) {
    add(deferredTaxAssetCreated, basket, toCents(lossTax));
    tax += basketTax;
    let taxLeft = basketTax;
    const assets: TaxBasketKey[] =
      basket === 'ALL' ? ['ALL', 'PREFERRED_RATE', 'REGULAR_RATE'] : [basket, 'ALL'];
    for (const asset of assets) {
      const used = toCents(Math.min(taxLeft, left[asset] ?? 0));
      if (used <= 0) {
        continue;
      }
      add(deferredTaxAssetUtilized, asset, used);
      left[asset] = toCents((left[asset] ?? 0) - used);
      taxLeft -= used;
      utilized += used;
    }
  }

  return {
    // a year that uses no asset keeps its tax as computed, unrounded as before
    currentTaxExpense: utilized > 0 ? Math.max(0, toCents(tax - utilized)) : tax,
    deferredTaxAssetCreated,
    deferredTaxAssetUtilized,
  };
}

export function calculateCumulativeRnDExpenses(
  year: number,
  decoratedLedgerByYear: Map<number, DecoratedLedgerRecord[]>,
  reservesSortCodes: ReadonlySet<number>,
  profitLossByYear: Map<number, ProfitLossReportAmounts> = new Map(),
): number {
  let cumulativeResearchAndDevelopmentExpensesAmount = 0;
  for (const rndYear of [year - 2, year - 1, year]) {
    let profitLossHelperReportAmounts = profitLossByYear.get(rndYear);
    if (!profitLossHelperReportAmounts) {
      const rndDecoratedLedgerRecords = decoratedLedgerByYear.get(rndYear) ?? [];
      profitLossHelperReportAmounts = getProfitLossReportAmounts(rndDecoratedLedgerRecords);
      profitLossByYear.set(rndYear, profitLossHelperReportAmounts);
    }

    cumulativeResearchAndDevelopmentExpensesAmount += researchAndDevelopmentForTax(
      profitLossHelperReportAmounts.researchAndDevelopmentExpenses,
      rndYear,
      reservesSortCodes,
    ).amount;
  }

  return cumulativeResearchAndDevelopmentExpensesAmount;
}
