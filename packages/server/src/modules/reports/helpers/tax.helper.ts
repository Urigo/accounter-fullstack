import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { differenceInTimelessDays } from '../../../shared/helpers/index.js';
import { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import { BusinessTripAttendeesProvider } from '../../business-trips/providers/business-trips-attendees.provider.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import { businessTripSummary } from '../../business-trips/resolvers/business-trip-summary.resolver.js';
import { BusinessTripProto } from '../../business-trips/types.js';
import { ChargePriorPeriodProvider } from '../../charges/providers/charge-prior-period.provider.js';
import { computeDonationsTaxCredit } from '../../corporate-taxes/helpers/donations-tax-credit.helper.js';
import { CorporateTaxesProvider } from '../../corporate-taxes/providers/corporate-taxes.provider.js';
import { ClassificationHistoryProvider } from '../../financial-entities/providers/classification-history.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import {
  getSortCodeTaxTreatments,
  type SortCodeTaxTreatments,
} from '../../sort-codes/helpers/tax-treatment.helper.js';
import type { CommentaryProto, TaxReportComponentProto } from '../types.js';
import {
  collectForeignTaxWithheld,
  foreignTaxCreditWarnings,
  type ForeignTaxOnIncome,
  type LockedForeignTaxCredit,
} from './foreign-tax-withheld.helper.js';
import {
  amountByFinancialEntityIdAndSortCodeValidations,
  FilteringOptions,
  recordsByFinancialEntityIdAndSortCodeValidations,
} from './misc.helper.js';
import { tripExcessWithoutPriorPeriods } from './prior-period-trips.helper.js';
import { splitPriorPeriodRecords } from './prior-period.helper.js';
import {
  DecoratedLedgerRecord,
  getProfitLossReportAmounts,
  isResearchAndDevelopmentSortCode,
  PROFIT_LOSS_SORT_CODES,
} from './profit-and-loss.helper.js';
import { sumComponents, takenOff } from './tax-report-explanations.helper.js';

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
 * The admin context of the business a tax computation is for: the one given, else that of
 * `ownerId`, else the session's active business. An `ownerId` without an admin context is refused
 * rather than computed with the active business's settings.
 */
async function resolveTaxAdminContext(
  injector: Injector,
  /** The reported business's own admin context, when the caller already loaded it */
  givenContext?: AdminContext,
  ownerId?: string,
): Promise<AdminContext> {
  if (givenContext) {
    const givenOwnerId = givenContext.ownerId;
    if (ownerId && givenOwnerId.toLowerCase() !== ownerId.toLowerCase()) {
      throw new Error(
        `Tax computation for business ${ownerId} was given the admin context of ${givenOwnerId}`,
      );
    }
    return givenContext;
  }
  if (!ownerId) {
    return injector.get(AdminContextProvider).getVerifiedAdminContext();
  }
  const ownerContext = await injector
    .get(AdminContextProvider)
    .adminContextByOwnerIdLoader.load(ownerId.toLowerCase());
  if (!ownerContext) {
    throw new GraphQLError(
      `Business ${ownerId} has no admin context: its tax computation needs its own tax categories`,
    );
  }
  return ownerContext;
}

/**
 * The tax computation of `year`, shared by the tax report, the tax-expense charge and 6111 so they
 * always agree. `decoratedLedgerByYear` must hold `year` and the two years before it (section 20A).
 *
 * It is the computation of one business: `ownerId` (or the business of `adminContext`), which
 * must be the business whose ledger `decoratedLedgerByYear` holds. With neither, it is the
 * session's active business. Every input is read for that business: its tax categories, sort
 * codes, corporate tax rates and business trips (#5207).
 */
/**
 * The reference of the ledger record by which the tax expenses charge settles the year's foreign
 * tax credit: it moves the credit from the withholding tax category to the tax authority. The
 * computation reads the withheld tax without it.
 */
export const FOREIGN_TAX_CREDIT_REFERENCE = 'foreign-tax-credit';

export async function calculateYearTax(
  injector: Injector,
  year: number,
  decoratedLedgerByYear: Map<number, DecoratedLedgerRecord[]>,
  profitLossByYear: Map<number, ProfitLossReportAmounts> = new Map(),
  /** The reported business's admin context; read for `ownerId` when omitted */
  adminContext?: AdminContext,
  /** The reported business; defaults to the one of `adminContext`, else the session's active one */
  ownerId?: string,
) {
  const ownerAdminContext = await resolveTaxAdminContext(injector, adminContext, ownerId);
  const decoratedLedgerRecords = decoratedLedgerByYear.get(year) ?? [];
  const profitAndLoss = profitLossByYear.getOrInsertComputed(year, () =>
    getProfitLossReportAmounts(decoratedLedgerRecords),
  );

  // the reported business's own sort codes, like its tax categories
  // as they were in each tax year: the year itself and the two before it (section 20A)
  const [twoYearsBefore, yearBefore, sortCodeTaxTreatments] = await Promise.all(
    [year - 2, year - 1, year].map(treatmentsYear =>
      getSortCodeTaxTreatments(injector, ownerAdminContext.ownerId, treatmentsYear),
    ),
  );
  const reservesByYear = new Map([
    [year - 2, twoYearsBefore.RESERVES],
    [year - 1, yearBefore.RESERVES],
    [year, sortCodeTaxTreatments.RESERVES],
  ]);

  // What the marked charges book for an earlier year is no income or expense of these years for
  // tax: it is taken out whole, and every other adjustment is of the rest only, so that nothing
  // is added back twice. The books' profit stays the starting point.
  const priorPeriod = splitPriorPeriodRecords(
    [year - 2, year - 1, year],
    decoratedLedgerByYear,
    profitLossByYear,
    await injector
      .get(ChargePriorPeriodProvider)
      .getYearsByOwnerIdLoader.load(ownerAdminContext.ownerId),
  );

  const researchAndDevelopment = researchAndDevelopmentForTax(
    priorPeriod.profitLossForTax(year).researchAndDevelopmentExpenses,
    year,
    sortCodeTaxTreatments.RESERVES,
  );
  const researchAndDevelopmentAddBack = researchAndDevelopment.amount * -1;
  const researchAndDevelopmentByYear = researchAndDevelopmentForTaxByYear(
    year,
    priorPeriod.ledgerForTax,
    rndYear => reservesByYear.get(rndYear) ?? sortCodeTaxTreatments.RESERVES,
    priorPeriod.profitLossByYearForTax,
  );
  const taxableCumulativeResearchAndDevelopment =
    researchAndDevelopmentByYear.reduce((sum, { amount }) => sum + amount, 0) / 3;

  const taxAmounts = await calculateTaxAmounts(
    injector,
    year,
    priorPeriod.ledgerForTax.get(year) ?? [],
    researchAndDevelopmentAddBack,
    taxableCumulativeResearchAndDevelopment,
    profitAndLoss.profitBeforeTax.amount,
    sortCodeTaxTreatments,
    ownerAdminContext,
    priorPeriod.recordsOfPriorPeriods(year),
    priorPeriod.chargesOfPriorPeriods(year),
  );

  return {
    profitAndLoss,
    /** R&D for tax, as booked (negative); the tax report lists its records */
    researchAndDevelopment,
    researchAndDevelopmentAddBack,
    taxableCumulativeResearchAndDevelopment,
    ...taxAmounts,
    /** What `researchAndDevelopmentExpensesForTax` is made of */
    researchAndDevelopmentForTaxComponents: [
      ...researchAndDevelopmentByYear.map(({ year, amount }): TaxReportComponentProto => ({
        kind: 'RESEARCH_AND_DEVELOPMENT_THIRD',
        year,
        amount: amount / 3,
      })),
      ...taxAmounts.researchAndDevelopmentForTaxComponents,
    ],
  };
}

/**
 * The tax adjustments and current tax of `year` from one business's decorated ledger. The business
 * is the one of `adminContext` (the session's active business when omitted); its tax categories,
 * sort codes, corporate tax rates and business trips are the ones read.
 */
export async function calculateTaxAmounts(
  injector: Injector,
  year: number,
  decoratedLedgerRecords: DecoratedLedgerRecord[],
  yearlyResearchAndDevelopmentExpensesAmount: number,
  threeYearsResearchAndDevelopmentExpensesForTax: number,
  profitBeforeTaxAmount: number,
  /** the tax treatments of the owner's sort codes; read from the owner's sort codes when omitted */
  sortCodeTaxTreatments?: SortCodeTaxTreatments,
  /** The reported business's admin context; defaults to the session's active business */
  adminContext?: AdminContext,
  /**
   * The year's records that belong to an earlier year. They are in `profitBeforeTaxAmount` but not
   * in `decoratedLedgerRecords`: they are taken out of the profit whole, and adjusted for nothing else
   */
  priorPeriodRecords: DecoratedLedgerRecord[] = [],
  /** Every charge that belongs to an earlier year, also those that book nothing in this one */
  chargesOfPriorPeriods: ReadonlySet<string> = new Set(),
) {
  const ownerAdminContext = await resolveTaxAdminContext(injector, adminContext);
  const ownerId = ownerAdminContext.ownerId.toLowerCase();
  const {
    RESERVES: reservesSortCodes,
    NONTAXABLE_LINKAGE: nontaxableLinkageSortCodes,
    REGULAR_RATE_INCOME: regularRateIncomeSortCodes,
    BUSINESS_TRIPS: businessTripsSortCodes,
    NON_DEDUCTIBLE_RND: nonDeductibleRndSortCodes,
  } = sortCodeTaxTreatments ?? (await getSortCodeTaxTreatments(injector, ownerId, year));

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
    authorities: { taxBusinessId },
  } = ownerAdminContext;

  // the rates of the reported business: a business under a tax incentive regime has its own, and
  // the by-date loader reads the session's active business
  const taxRateVariablesPromise = injector
    .get(CorporateTaxesProvider)
    .getCorporateTaxByCorporateIdAndDate(ownerId, `${year}-01-01` as TimelessDateString);
  // the excess of a trip, without the part of the charges of earlier years
  const summarizeTrip = async (
    trip: BusinessTripProto,
    priorPeriodChargeIds: ReadonlySet<string>,
  ) => {
    const summary = await businessTripSummary(injector, trip);
    const { excess, uncheckedRefund } = await tripExcessWithoutPriorPeriods(
      injector,
      trip,
      summary,
      priorPeriodChargeIds,
      ownerAdminContext,
    );
    return {
      name: trip.name ?? trip.id,
      excessExpenses: excess,
      uncheckedRefund,
      hasErrors: !!summary.errors?.length,
    };
  };
  const chargesTakenOut = new Set(
    priorPeriodRecords.map(record => record.charge_id).filter(id => id !== null),
  );
  const businessTripsPromise = injector
    .get(BusinessTripsProvider)
    .getBusinessTripsByDates({
      fromDate: `${year}-01-01` as TimelessDateString,
      toDate: `${year}-12-31` as TimelessDateString,
      // row-level security lets the trips of every business in the read scope through
      ownerId,
    })
    .then(trips =>
      Promise.all(trips.map(trip => summarizeTrip(trip as BusinessTripProto, chargesTakenOut))),
    );
  // trips with no attendee dates are in no year for the query above: they are only named
  const undatedBusinessTripsPromise = injector
    .get(BusinessTripsProvider)
    .getUndatedBusinessTripsWithLedgerByDates({
      fromDate: `${year}-01-01` as TimelessDateString,
      toDate: `${year}-12-31` as TimelessDateString,
      ownerId,
    });
  // trips that cross the start or the end of the year: the year gets the part of its days. A
  // charge booked in another year of the trip counts in that part, unless it belongs to a year
  // before this one. A locked year leaves these trips out, so a mark never changes its amount
  const yearEndBusinessTripsPromise = injector
    .get(BusinessTripsProvider)
    .getBusinessTripsCrossingDates({
      fromDate: `${year}-01-01` as TimelessDateString,
      toDate: `${year}-12-31` as TimelessDateString,
      ownerId,
    })
    .then(trips =>
      Promise.all(
        trips.map(async (trip): Promise<YearEndBusinessTrip & { uncheckedRefund: boolean }> => {
          const [summarized, attendees] = await Promise.all([
            summarizeTrip(trip as BusinessTripProto, chargesOfPriorPeriods),
            injector
              .get(BusinessTripAttendeesProvider)
              .getBusinessTripsAttendeesByBusinessTripIdLoader.load(trip.id),
          ]);
          return { ...summarized, attendees: attendees ?? [] };
        }),
      ),
    );
  const [taxRateVariables, businessTrips, undatedBusinessTrips, yearEndBusinessTrips] =
    await Promise.all([
      taxRateVariablesPromise,
      businessTripsPromise,
      undatedBusinessTripsPromise,
      yearEndBusinessTripsPromise,
    ]);

  if (!taxRateVariables) {
    throw new GraphQLError('No tax rate for year');
  }

  // read over the whole scope, but only matched by id against the entities of the business's own
  // ledger records, so another business's categories never count
  // The flag as it was in the tax year, not as it is now.
  const classificationTimeline = await injector.get(ClassificationHistoryProvider).getTimeline();
  const excludedTaxCategories = await injector
    .get(TaxCategoriesProvider)
    .getAllTaxCategories()
    .then(res => res.filter(tc => classificationTimeline.taxExcludedAt(tc, year)).map(tc => tc.id));

  const untaxableGiftsFilter: FilteringOptions = {
    rule: taxCategoryId => taxCategoryId === untaxableGiftsTaxCategoryId,
    negate: true,
  };
  const finesFilter: FilteringOptions = {
    rule: taxCategoryId => taxCategoryId === fineTaxCategoryId,
    negate: true,
  };
  // Donations (6111 line 183): not a deductible expense, so they are added back. They earn a
  // section 46 credit instead (`computeDonationsTaxCredit`), which the year's tax is after.
  // A category that is already added back in another role is not added back again as donations, and
  // earns no credit
  const donationsAddedBackApart =
    !!donationsTaxCategoryId &&
    donationsTaxCategoryId !== fineTaxCategoryId &&
    donationsTaxCategoryId !== untaxableGiftsTaxCategoryId &&
    donationsTaxCategoryId !== salaryExcessExpensesTaxCategoryId;
  const isDonations = (financialEntityId: string) =>
    donationsAddedBackApart && financialEntityId === donationsTaxCategoryId;
  const donationsFilter: FilteringOptions = { rule: isDonations, negate: true };
  // The salary excess expenses category (non-taxable salary expenses) is added back on a line of
  // its own (`salaryExcessExpensesAmount`), so on a reserves sort code it is not a reserve too. The
  // same goes for the donations, here and in the filters below that go by sort code
  const reservesFilter: FilteringOptions = {
    rule: (financialEntityId, sortCode) =>
      reservesSortCodes.has(sortCode) &&
      !excludedTaxCategories.includes(financialEntityId) &&
      financialEntityId !== salaryExcessExpensesTaxCategoryId &&
      !isDonations(financialEntityId),
    negate: true,
  };
  const nontaxableLinkageFilter: FilteringOptions = {
    rule: (financialEntityId, sortCode) =>
      nontaxableLinkageSortCodes.has(sortCode) &&
      excludedTaxCategories.includes(financialEntityId) &&
      !isDonations(financialEntityId),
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
  // The realized result of securities sales, with the exchange rate part of it: a capital gain
  // or loss. A capital gain is taxed at the regular rate, and a capital loss is never offset
  // against business income, so the result belongs with the regular-rate income whatever sort
  // code its tax categories are on. The securities expenses (trading fees, investment management)
  // are part of that computation: they lower a capital gain and add to a capital loss, and are
  // deducted from no other income (the accountant's ruling)
  const securitiesCapitalTaxCategoryIds = new Set(
    [
      securitiesTaxCategories.FOREIGN_SECURITIES_SALE_GAIN,
      securitiesTaxCategories.FOREIGN_SECURITIES_SALE_LOSS,
      securitiesTaxCategories.FOREIGN_SECURITIES_SALE_EXCHANGE_GAIN,
      securitiesTaxCategories.FOREIGN_SECURITIES_SALE_EXCHANGE_LOSS,
      securitiesTaxCategories.FOREIGN_SECURITIES_FEES,
      securitiesTaxCategories.FINANCIAL_CONSULTANCY,
    ].filter(Boolean),
  );
  // The dividends and interest of securities a capital loss of the same year may be offset
  // against (section 92(a)(4) of the Income Tax Ordinance). Interest on a bank deposit is not
  // income of a security, and a local dividend is not taxable income of a company (section 126(b))
  const securitiesIncomeTaxCategoryIds = new Set(
    [
      securitiesTaxCategories.FOREIGN_DIVIDEND_INCOME,
      securitiesTaxCategories.FOREIGN_BOND_INTEREST_INCOME,
      securitiesTaxCategories.LOCAL_BOND_INTEREST_INCOME,
    ].filter(Boolean),
  );
  // Income under the REGULAR_RATE_INCOME sort codes (991 in the standard chart, e.g. capital gains
  // on fixed assets) is taxed at the regular rate (`original_tax_rate`), never at the possibly
  // reduced `tax_rate` the rest of the income gets, and so is the result of securities sales. The
  // unrealized securities amounts above are not income of either rate, so they are left out here:
  // `securitiesFairValue` takes them out of the profit, and counting them here too would move
  // them into the income taxed at `tax_rate`. Donations on such a sort code are left out too: they
  // are not deductible from either income, and the add-back takes them out of the profit
  const specialTaxableIncomeFilter: FilteringOptions = {
    rule: (taxCategoryId, sortCode) =>
      ((regularRateIncomeSortCodes.has(sortCode) && !isDonations(taxCategoryId)) ||
        securitiesCapitalTaxCategoryIds.has(taxCategoryId)) &&
      !securitiesFairValueTaxCategoryIds.has(taxCategoryId),
    negate: false,
  };
  const securitiesCapitalResultFilter: FilteringOptions = {
    rule: taxCategoryId => securitiesCapitalTaxCategoryIds.has(taxCategoryId),
    negate: false,
  };
  // only what is taxed at the regular rate: on another sort code it is not in that income
  const securitiesIncomeFilter: FilteringOptions = {
    rule: (taxCategoryId, sortCode) =>
      securitiesIncomeTaxCategoryIds.has(taxCategoryId) && regularRateIncomeSortCodes.has(sortCode),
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
    securitiesCapitalResult,
    securitiesIncome,
  ] = recordsByFinancialEntityIdAndSortCodeValidations(decoratedLedgerRecords, [
    untaxableGiftsFilter,
    finesFilter,
    reservesFilter,
    nontaxableLinkageFilter,
    specialTaxableIncomeFilter,
    securitiesFairValueFilter,
    donationsFilter,
    securitiesCapitalResultFilter,
    securitiesIncomeFilter,
  ]);

  // An expense of an earlier year is added back and an income of one deducted
  const [priorPeriodAdjustments] = recordsByFinancialEntityIdAndSortCodeValidations(
    priorPeriodRecords,
    [{ rule: (_, sortCode) => PROFIT_LOSS_SORT_CODES.includes(sortCode), negate: true }],
  );

  // What is taken out whole gets no relief of its own either; the reports warn of it
  // (`priorPeriodReliefWarnings`)
  const reliefsByCharge = await Promise.all(
    Map.groupBy(priorPeriodRecords, record => record.charge_id)
      .values()
      .map(async records => {
        const withheld = await collectForeignTaxWithheld(injector, {
          ownerId,
          taxBusinessId,
          taxCategories: securitiesTaxCategories,
          records,
        });
        const [donations, researchAndDevelopment, securitiesLoss] =
          amountByFinancialEntityIdAndSortCodeValidations(records, [
            donationsFilter,
            {
              rule: (_, sortCode) =>
                isResearchAndDevelopmentSortCode(sortCode) && !reservesSortCodes.has(sortCode),
              negate: true,
            },
            { ...securitiesCapitalResultFilter, negate: true },
          ]);
        return {
          foreignTax: withheld.income.reduce((sum, kind) => sum + kind.foreignTax, 0),
          israeliTax: withheld.israeliTax,
          donations,
          researchAndDevelopment,
          securitiesLoss,
        };
      }),
  );
  // Each charge on its own: a refund on one must not hide what another gives up
  const givenUp = (relief: keyof PriorPeriodReliefs) =>
    reliefsByCharge.reduce((sum, reliefs) => sum + Math.max(reliefs[relief], 0), 0);
  // Tax withheld and its reversal are two charges, and leave nothing to give up
  const netWithheld = (relief: 'foreignTax' | 'israeliTax') =>
    reliefsByCharge.reduce((sum, reliefs) => sum + reliefs[relief], 0);
  const priorPeriodReliefs: PriorPeriodReliefs = {
    foreignTax: netWithheld('foreignTax'),
    israeliTax: netWithheld('israeliTax'),
    donations: givenUp('donations'),
    researchAndDevelopment: givenUp('researchAndDevelopment'),
    securitiesLoss: givenUp('securitiesLoss'),
  };

  const businessTripsComponents: TaxReportComponentProto[] = [];
  // A trip whose summary reports errors (no tax variables for its dates, a flight without a
  // class, ...) has no total row, or one that lacks a part. A trip without attendee dates that has
  // ledger in the year is not summarised at all. Either way its excess expenses are missing from
  // the amount, and the reports that use the amount say so (`unsummarisedBusinessTripsWarning`).
  const unsummarisedBusinessTrips: string[] = undatedBusinessTrips.map(trip => trip.name);
  for (const { name, excessExpenses, hasErrors } of businessTrips) {
    businessTripsComponents.push({ kind: 'BUSINESS_TRIP', name, amount: excessExpenses });
    if (hasErrors) {
      unsummarisedBusinessTrips.push(name);
    }
  }

  // A year whose ledger is locked stays as it was reported
  const yearLocked =
    !!ownerAdminContext.ledgerLock && ownerAdminContext.ledgerLock >= `${year}-12-31`;

  // A trip that crosses the year end adds the part of its days in this year. A year whose ledger
  // is locked was reported without it and stays so: the part is only named.
  const yearEnd = yearEndBusinessTripParts(yearEndBusinessTrips, year, yearLocked);
  businessTripsComponents.push({ kind: 'YEAR_END_BUSINESS_TRIPS', amount: yearEnd.amount });
  unsummarisedBusinessTrips.push(...yearEnd.unsummarised);

  const tripsWithUncheckedRefunds = [
    ...businessTrips,
    ...yearEndBusinessTrips.filter(
      trip => !yearLocked && businessTripDaysShareInYear(trip.attendees, year) > 0,
    ),
  ]
    .filter(trip => trip.uncheckedRefund)
    .map(trip => trip.name);

  const businessTripsExcludedFilter: FilteringOptions = {
    rule: (financialEntityId: string, sortCode: number) => {
      return (
        businessTripsSortCodes.has(sortCode) &&
        excludedTaxCategories.includes(financialEntityId) &&
        !isDonations(financialEntityId)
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
        nonDeductibleRndSortCodes.has(sortCode) &&
        excludedTaxCategories.includes(financialEntityId) &&
        !isDonations(financialEntityId)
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

  businessTripsComponents.push({
    kind: 'TAX_EXCLUDED_BUSINESS_TRIPS',
    amount: businessTripsExcludedAmount,
  });
  const businessTripsExcessExpensesAmount = sumComponents(businessTripsComponents);

  // The foreign securities income by kind, each with the foreign tax withheld on it: the tax is
  // credited against the Israeli tax on that kind of income only. The withheld tax is what the
  // year's ledger debited on the withholding tax category, on any sort code, without the Israeli
  // tax and the tax on redemptions that are booked on it too (`collectForeignTaxWithheld`). The
  // record by which the tax expenses charge settles the credit against the tax authority is not a
  // refund of withheld tax: it is left out, so that booking the credit does not undo it
  const foreignTaxWithheld = await collectForeignTaxWithheld(injector, {
    ownerId,
    taxBusinessId,
    taxCategories: securitiesTaxCategories,
    records: decoratedLedgerRecords.filter(
      record => record.reference1 !== FOREIGN_TAX_CREDIT_REFERENCE,
    ),
  });
  const securitiesIncomeAmounts = amountByFinancialEntityIdAndSortCodeValidations(
    decoratedLedgerRecords,
    foreignTaxWithheld.income.map(({ incomeTaxCategoryId }) => ({
      rule: (taxCategoryId: string, sortCode: number) =>
        taxCategoryId === incomeTaxCategoryId && regularRateIncomeSortCodes.has(sortCode),
      negate: false,
    })),
  );

  const researchAndDevelopmentExpensesForTax =
    threeYearsResearchAndDevelopmentExpensesForTax + yearlyRndExcludedRnd;

  // The list is the formula: the tax report shows it as the explanation of the adjusted profit, so
  // a new adjustment is a new component here
  const adjustedProfitComponents: TaxReportComponentProto[] = [
    { kind: 'PROFIT_BEFORE_TAX', amount: profitBeforeTaxAmount },
    { kind: 'RESEARCH_AND_DEVELOPMENT', amount: yearlyResearchAndDevelopmentExpensesAmount },
    { kind: 'FINES', amount: fines.amount },
    { kind: 'UNTAXABLE_GIFTS', amount: untaxableGifts.amount },
    { kind: 'BUSINESS_TRIPS_EXCESS', amount: businessTripsExcessExpensesAmount },
    { kind: 'SALARY_EXCESS', amount: salaryExcessExpensesAmount },
    { kind: 'RESERVES', amount: reserves.amount },
    { kind: 'NONTAXABLE_LINKAGE', amount: nontaxableLinkage.amount },
    { kind: 'DONATIONS', amount: donations.amount },
    { kind: 'PRIOR_PERIOD', amount: priorPeriodAdjustments.amount },
    { kind: 'SECURITIES_FAIR_VALUE', amount: securitiesFairValue.amount },
    { kind: 'RESEARCH_AND_DEVELOPMENT_FOR_TAX', amount: researchAndDevelopmentExpensesForTax },
  ];
  const adjustedProfitAmount = sumComponents(adjustedProfitComponents);
  const taxableIncomeAmount = adjustedProfitAmount - specialTaxableIncome.amount;

  // `tax_rate` is the rate of the year's income outside the REGULAR_RATE_INCOME sort codes: the
  // preferred rate for a business under a tax incentive regime, otherwise the regular rate
  const taxRate = Number(taxRateVariables.tax_rate) / 100;

  // `original_tax_rate` is the regular (non-preferred) rate. It is the rate of the
  // REGULAR_RATE_INCOME income, and is returned as `specialTaxRate` (the name the report, the GraphQL field and the
  // client already use for the rate of that "special" income)
  const regularTaxRate = Number(taxRateVariables.original_tax_rate) / 100;

  const securitiesIncomeWith = (foreignTaxOf: (kind: ForeignTaxOnIncome) => number) =>
    foreignTaxWithheld.income.map((income, index) => ({
      kind: income.kind,
      income: securitiesIncomeAmounts[index],
      foreignTax: foreignTaxOf(income),
      withholdingTaxCategoryId: income.withholdingTaxCategoryId,
    }));
  const currentTaxWith = (securitiesIncomeForeignTax: ReturnType<typeof securitiesIncomeWith>) =>
    computeCurrentTax({
      taxableIncomeAmount,
      taxRate,
      specialTaxableIncomeAmount: specialTaxableIncome.amount,
      specialTaxRate: regularTaxRate,
      capitalResultAmount: securitiesCapitalResult.amount,
      capitalLossOffsetRoom: securitiesIncome.amount,
      securitiesIncomeForeignTax,
    });
  const correctSecuritiesIncome = securitiesIncomeWith(kind => kind.foreignTax);
  const correctTax = currentTaxWith(correctSecuritiesIncome);
  // A locked year was reported with everything on the withholding categories credited as foreign
  // tax, and stays so: what it would be is only named
  const creditsAllWithheldTax = yearLocked;
  const securitiesIncomeForeignTax = creditsAllWithheldTax
    ? securitiesIncomeWith(kind => kind.balance)
    : correctSecuritiesIncome;
  const currentTax = creditsAllWithheldTax
    ? currentTaxWith(securitiesIncomeForeignTax)
    : correctTax;
  const lockedForeignTaxCredit: LockedForeignTaxCredit | null = creditsAllWithheldTax
    ? { reported: currentTax, corrected: correctTax }
    : null;

  const donationsTaxCredit = computeDonationsTaxCredit({
    year,
    // TODO(section 46): every booked donation is taken to be to an approved institution, as the books
    // do not say
    donations: donations.amount,
    // TODO(section 46): assumed that the 30% ceiling is of the income at both rates, without netting
    // a loss at one rate against income at the other
    taxableIncome: totalTaxableIncome(currentTax.taxBaskets),
    // TODO(section 46): assumed that the foreign tax credit is used before this one
    taxDue: currentTax.currentTaxExpense - currentTax.foreignTaxCredit,
    // TODO(section 46): assumed for a preferred enterprise too, as the section names the rate of
    // section 126(a), whatever rate the income is taxed at
    corporateTaxRate: regularTaxRate,
  });

  const foreignTaxCreditMessages = foreignTaxCreditWarnings(
    year,
    foreignTaxWithheld,
    lockedForeignTaxCredit,
  );

  return {
    /** Taxable income before the income taxed apart is taken out of it */
    adjustedProfitAmount,
    /** What `adjustedProfitAmount` is the sum of */
    adjustedProfitComponents,
    /** What is in `researchAndDevelopmentExpensesForTax` beside the three-year spread */
    researchAndDevelopmentForTaxComponents: [
      { kind: 'NON_DEDUCTIBLE_RESEARCH_AND_DEVELOPMENT', amount: yearlyRndExcludedRnd },
    ] as TaxReportComponentProto[],
    /** What `businessTripsExcessExpensesAmount` is made of */
    businessTripsComponents,
    researchAndDevelopmentExpensesForTax,
    fines,
    untaxableGifts,
    donations,
    priorPeriodAdjustments,
    /** The parts of the prior-period adjustments that would have given a relief */
    priorPeriodReliefs,
    businessTripsExcessExpensesAmount,
    unsummarisedBusinessTrips,
    yearEndBusinessTripsLeftOut: yearEnd.leftOut,
    /** Trips whose excess is not computed without a marked refund, see `uncheckedRefund` */
    tripsWithUncheckedRefunds,
    salaryExcessExpensesAmount,
    reserves,
    nontaxableLinkage,
    securitiesFairValue,
    taxableIncomeAmount,
    taxRate,
    specialTaxableIncome,
    specialTaxRate: regularTaxRate,
    securitiesCapitalResult,
    ...currentTax,
    /** The foreign securities income by kind: the tax on it that the credit counts, and the credit */
    securitiesIncomeForeignTax: securitiesIncomeForeignTax.map((income, index) => ({
      ...income,
      credited: currentTax.foreignTaxCreditByIncome[index],
    })),
    /** Whether that tax is all that is booked on the withholding categories, Israeli tax included */
    creditsAllWithheldTax,
    /** The year's tax after the credit for donations; before the foreign tax credit */
    currentTaxExpense: currentTax.currentTaxExpense - donationsTaxCredit.credit,
    donationsTaxCredit,
    foreignTaxCreditWarnings: foreignTaxCreditMessages.warnings,
    /** What is not credited and where it goes, with nothing wrong in the figures */
    foreignTaxCreditNotes: foreignTaxCreditMessages.notes,
  };
}

/**
 * The warning the tax report and the annual forms (6111 line 110, 1214 code 072) show when some of
 * the year's business trips could not be summarised: their excess expenses are missing from the
 * tax computation. `null` when every trip was summarised.
 */
export function unsummarisedBusinessTripsWarning(
  year: number,
  tripNames: readonly string[] | undefined,
): string | null {
  if (!tripNames?.length) {
    return null;
  }
  const names = tripNames.join(', ');
  return `The excess expenses of ${year} may be too low: these business trips could not be summarised in full, so their excess expenses may be missing: ${names}. Complete the trips' attendees, dates and expenses`;
}

/** A trip that has days in the tax year and days in another one. */
export type YearEndBusinessTrip = {
  name: string;
  /** The excess expenses of the whole trip, as its summary computes them */
  excessExpenses: number;
  /** The summary reported a problem: the excess may lack a part */
  hasErrors: boolean;
  attendees: ReadonlyArray<{
    arrival: TimelessDateString | null;
    departure: TimelessDateString | null;
  }>;
};

/**
 * The share of a trip's days that fall in `year`, from 0 to 1. A day counts once per attendee who
 * is on the trip that day, from arrival to departure inclusive, as the trip summary counts days
 * for the daily ceilings. An attendee without both dates has no days.
 */
export function businessTripDaysShareInYear(
  attendees: YearEndBusinessTrip['attendees'],
  year: number,
): number {
  const yearStart = `${year}-01-01` as TimelessDateString;
  const yearEnd = `${year}-12-31` as TimelessDateString;
  let days = 0;
  let daysInYear = 0;
  for (const { arrival, departure } of attendees) {
    if (!arrival || !departure || departure < arrival) {
      continue;
    }
    days += differenceInTimelessDays(departure, arrival) + 1;
    const from = arrival > yearStart ? arrival : yearStart;
    const to = departure < yearEnd ? departure : yearEnd;
    if (to >= from) {
      daysInYear += differenceInTimelessDays(to, from) + 1;
    }
  }
  return days === 0 ? 0 : daysInYear / days;
}

/**
 * What the trips that cross the year end add to the excess expenses of `year`.
 *
 * The ceilings are applied to the whole trip, as for any trip (the trip summary), and the trip's
 * excess is then divided between its years by its days in each (`businessTripDaysShareInYear`).
 * Dividing the expenses themselves by their dates would compare each year's payments with that
 * year's days, and a trip is seldom paid for on the days it is taken: flights are bought ahead and
 * a card is debited weeks later.
 *
 * `locked`: the ledger of the year is locked. The year was reported without these trips, so its
 * part is left out of the amount and listed in `leftOut` for a warning.
 */
export function yearEndBusinessTripParts(
  trips: ReadonlyArray<YearEndBusinessTrip>,
  year: number,
  locked: boolean,
): {
  amount: number;
  leftOut: Array<{ name: string; amount: number }>;
  unsummarised: string[];
} {
  let amount = 0;
  const leftOut: Array<{ name: string; amount: number }> = [];
  const unsummarised: string[] = [];
  for (const trip of trips) {
    const share = businessTripDaysShareInYear(trip.attendees, year);
    if (share === 0) {
      continue;
    }
    if (trip.hasErrors) {
      unsummarised.push(trip.name);
    }
    const part = trip.excessExpenses * share;
    if (part === 0) {
      continue;
    }
    if (locked) {
      leftOut.push({ name: trip.name, amount: part });
    } else {
      amount += part;
    }
  }
  return { amount, leftOut, unsummarised };
}

/**
 * The warning the tax report and the annual forms show for a locked year that has trips crossing
 * its end: their part of the excess expenses is not in the year's amount. `null` when there is
 * none.
 */
export function yearEndBusinessTripsLeftOutWarning(
  year: number,
  leftOut: ReadonlyArray<{ name: string; amount: number }> | undefined,
): string | null {
  if (!leftOut?.length) {
    return null;
  }
  const total = Math.round(leftOut.reduce((sum, trip) => sum + trip.amount, 0));
  const names = leftOut.map(trip => trip.name).join(', ');
  return `The excess expenses of ${year} leave out ${total} of business trips that cross the year end: ${names}. This is the trips' excess expenses for their days in ${year}. The ledger of ${year} is locked, so the year stays as it was reported: decide with the accountant whether to amend it`;
}

/** The warning about trips with a refund that is a prior-period adjustment and whose excess is not computed again */
function uncheckedTripRefundsWarning(
  year: number,
  names: readonly string[] | undefined,
): string | null {
  return names?.length
    ? `The excess expenses of ${year} may be too low: a refund of accommodation, a first class flight or school fees in these business trips is marked as belonging to an earlier year, and their excess expenses are not computed again without it: ${names.join(', ')}. Check the trips' excess expenses by hand`
    : null;
}

/** Every warning about the business trips behind a year's excess expenses, for the reports. */
export function businessTripsExcessExpensesWarnings(
  year: number,
  taxAmounts:
    | {
        unsummarisedBusinessTrips?: readonly string[];
        yearEndBusinessTripsLeftOut?: ReadonlyArray<{ name: string; amount: number }>;
        tripsWithUncheckedRefunds?: readonly string[];
      }
    | undefined,
): string[] {
  return [
    unsummarisedBusinessTripsWarning(year, taxAmounts?.unsummarisedBusinessTrips),
    yearEndBusinessTripsLeftOutWarning(year, taxAmounts?.yearEndBusinessTripsLeftOut),
    uncheckedTripRefundsWarning(year, taxAmounts?.tripsWithUncheckedRefunds),
  ].filter(warning => warning !== null);
}

/** What the prior-period adjustments of a year hold that would have given a relief, or tax paid */
export type PriorPeriodReliefs = Record<
  'foreignTax' | 'israeliTax' | 'donations' | 'researchAndDevelopment' | 'securitiesLoss',
  number
>;

/**
 * The warnings about reliefs that marking a charge as a prior-period adjustment gives up: its
 * amounts are taken out of the year whole, so no credit or spread is computed on them, and nothing
 * is computed for the year they belong to.
 */
export function priorPeriodReliefWarnings(year: number, reliefs: PriorPeriodReliefs): string[] {
  const foreignTax = Math.round(reliefs.foreignTax);
  const israeliTax = Math.round(reliefs.israeliTax);
  const donations = Math.round(reliefs.donations);
  const researchAndDevelopment = Math.round(reliefs.researchAndDevelopment);
  const securitiesLoss = Math.round(reliefs.securitiesLoss);
  const warnings: string[] = [];
  if (foreignTax > 0) {
    warnings.push(
      `The prior-period adjustments of ${year} include ${foreignTax} of foreign tax withheld, which is credited in no year: decide with the accountant whether to amend the year it belongs to`,
    );
  }
  if (israeliTax > 0) {
    warnings.push(
      `The prior-period adjustments of ${year} include ${israeliTax} of Israeli tax the bank withheld on foreign securities, a payment on account of tax: decide with the accountant which year it counts in`,
    );
  }
  if (donations > 0) {
    warnings.push(
      `The prior-period adjustments of ${year} include ${donations} of donations, which earn no tax credit in any year: decide with the accountant whether to amend the year they belong to`,
    );
  }
  if (researchAndDevelopment > 0) {
    warnings.push(
      `The prior-period adjustments of ${year} include ${researchAndDevelopment} of research and development expenses, which are in no three-year spread: decide with the accountant whether to amend the year they belong to`,
    );
  }
  if (securitiesLoss > 0) {
    warnings.push(
      `The prior-period adjustments of ${year} include ${securitiesLoss} of losses and expenses of securities, which are offset against no gain and carried forward to no year: decide with the accountant whether to amend the year they belong to`,
    );
  }
  return warnings;
}

/**
 * The bodies of income a year's tax is computed on. When the two rates differ, the income outside
 * the REGULAR_RATE_INCOME sort codes (`PREFERRED_RATE`) and the income under them (`REGULAR_RATE`)
 * are settled apart; with one rate there is nothing to keep apart, and the year has one basket,
 * `ALL`. `CAPITAL` is the capital loss of securities sales the year could not offset: it is
 * carried forward against capital gains only, at any number of rates.
 */
export type TaxBasketKey = 'ALL' | 'PREFERRED_RATE' | 'REGULAR_RATE' | 'CAPITAL';

export type TaxBasket = {
  basket: TaxBasketKey;
  /** The basket's taxable income; negative in a loss */
  income: number;
  /** What `income` is the sum of */
  incomeComponents: TaxReportComponentProto[];
  rate: number;
  /** The tax on the basket's income; 0 in a loss */
  tax: number;
  /** The part of `tax` that is on a capital gain: what a carried capital loss may lower */
  capitalGainTax: number;
  /** The basket's loss as a positive amount, or 0 */
  loss: number;
  /** The tax the loss will save once income of the same basket absorbs it: `loss` × `rate` */
  lossTax: number;
};

/** The taxable income of the baskets with a profit: a loss of one offsets nothing of another */
export function totalTaxableIncome(taxBaskets: readonly Pick<TaxBasket, 'income'>[]): number {
  return taxBaskets.reduce((total, { income }) => total + Math.max(0, income), 0);
}

function taxBasket(
  basket: TaxBasketKey,
  incomeComponents: TaxReportComponentProto[],
  rate: number,
  capitalGain = 0,
): TaxBasket {
  const income = sumComponents(incomeComponents);
  const loss = Math.max(0, -income);
  const profit = Math.max(0, income);
  return {
    basket,
    income,
    incomeComponents,
    rate,
    tax: profit * rate,
    capitalGainTax: Math.min(profit, Math.max(0, capitalGain)) * rate,
    loss,
    lossTax: loss * rate,
  };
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
 * The result of securities sales (`capitalResultAmount`, a part of the special income) is a
 * capital gain or loss. A gain is income of its basket like any other. A loss is offset only
 * against the securities dividends and interest of the same year (`capitalLossOffsetRoom`, also a
 * part of the special income), as far as the basket still has income: section 92(a)(4) of the
 * Income Tax Ordinance. What is left is the `CAPITAL` basket: a loss carried forward against
 * capital gains only (section 92(b)), which no other income of this year or a later one absorbs.
 *
 * Foreign tax withheld on securities income (`securitiesIncomeForeignTax`) is credited against the
 * Israeli tax on that kind of income, up to that tax. Israeli tax withheld on it is no part of it:
 * that is a payment on account, and changes neither the credit nor the loss offset. The income
 * whose tax the credit covers (the credit ÷ the rate) is not offset by the capital loss: the offset
 * would save no tax there, and would use up loss that can be carried forward.
 *
 * - `taxBaskets`: the baskets with their income, tax and loss.
 * - `currentTaxExpense`: the tax of the year, before any carried loss is used (see
 *   `computeDeferredTax`), before the foreign tax credit and before the credit for donations;
 *   never negative.
 * - `foreignTaxCredit`: the foreign tax credited against `currentTaxExpense`: a part of the year's
 *   tax that was already paid abroad, never more than the tax of the basket the income is in.
 * - `foreignTaxCreditByTaxCategory`: that credit by the withholding tax category the foreign tax
 *   is booked on (the kinds that name one), each to the cent. When the tax of the basket caps the
 *   credit, the kinds use it in their order. Two kinds can be booked on one category, so
 *   `foreignTaxCreditByIncome` has the same credit by the order of `securitiesIncomeForeignTax`.
 * - `taxableLoss`: the year's losses over its baskets, as a positive amount, or 0.
 * - `taxableIncomeLoss` / `specialTaxableIncomeLoss`: the loss of each income, or 0, without the
 *   capital loss. With one rate the single loss is reported as `taxableIncomeLoss`.
 * - `capitalLossOffset`: the capital loss offset against the year's securities dividends and
 *   interest. `capitalLoss`: the capital loss left to carry forward.
 * - `mixedRateLoss`: the rates differ, and one of the two incomes is in a loss while the other has
 *   a profit, so the year has both a tax and a loss to carry forward.
 */
export function computeCurrentTax({
  taxableIncomeAmount,
  taxRate,
  specialTaxableIncomeAmount,
  specialTaxRate,
  capitalResultAmount = 0,
  capitalLossOffsetRoom = 0,
  securitiesIncomeForeignTax = [],
}: {
  taxableIncomeAmount: number;
  taxRate: number;
  specialTaxableIncomeAmount: number;
  specialTaxRate: number;
  /** The realized result of securities sales, included in `specialTaxableIncomeAmount` */
  capitalResultAmount?: number;
  /** The securities dividends and interest, included in `specialTaxableIncomeAmount` */
  capitalLossOffsetRoom?: number;
  /**
   * The securities income by kind (each a part of `capitalLossOffsetRoom`), with the foreign tax
   * withheld on it
   */
  securitiesIncomeForeignTax?: readonly {
    income: number;
    foreignTax: number;
    /** The tax category the withheld foreign tax is booked on */
    withholdingTaxCategoryId?: string;
  }[];
}) {
  const separateBaskets = taxRate !== specialTaxRate;
  // the foreign tax a kind of income can use: no more than the tax on that income
  const creditableForeignTaxByKind = securitiesIncomeForeignTax.map(({ income, foreignTax }) =>
    Math.min(Math.max(0, foreignTax), Math.max(0, income) * specialTaxRate),
  );
  const creditableForeignTax = creditableForeignTaxByKind.reduce(
    (total, amount) => total + amount,
    0,
  );
  const incomeCoveredByForeignTax = specialTaxRate > 0 ? creditableForeignTax / specialTaxRate : 0;
  const capitalGain = Math.max(0, capitalResultAmount);
  const capitalLossOfYear = Math.max(0, -capitalResultAmount);
  // the regular-rate income before the capital loss: the loss lowers it only through the offset
  const specialIncome = specialTaxableIncomeAmount + capitalLossOfYear;
  const offsetBasketIncome = separateBaskets ? specialIncome : taxableIncomeAmount + specialIncome;
  const capitalLossOffset = Math.min(
    capitalLossOfYear,
    Math.max(0, capitalLossOffsetRoom - incomeCoveredByForeignTax),
    Math.max(0, offsetBasketIncome),
  );
  const capitalLoss = capitalLossOfYear - capitalLossOffset;

  const taxableIncomeComponent: TaxReportComponentProto = {
    kind: 'TAXABLE_INCOME',
    amount: taxableIncomeAmount,
  };
  const specialIncomeComponents: TaxReportComponentProto[] = [
    {
      kind:
        capitalLossOfYear > 0
          ? 'SPECIAL_TAXABLE_INCOME_BEFORE_CAPITAL_LOSS'
          : 'SPECIAL_TAXABLE_INCOME',
      amount: specialIncome,
    },
    takenOff('CAPITAL_LOSS_OFFSET', capitalLossOffset),
  ];
  const rateBaskets: TaxBasket[] = separateBaskets
    ? [
        taxBasket('PREFERRED_RATE', [taxableIncomeComponent], taxRate),
        taxBasket('REGULAR_RATE', specialIncomeComponents, specialTaxRate, capitalGain),
      ]
    : [
        taxBasket(
          'ALL',
          [taxableIncomeComponent, ...specialIncomeComponents],
          taxRate,
          capitalGain,
        ),
      ];
  const taxBaskets: TaxBasket[] =
    capitalLoss > 0
      ? [
          ...rateBaskets,
          taxBasket(
            'CAPITAL',
            [
              takenOff('SECURITIES_SALES_LOSS', capitalLossOfYear),
              { kind: 'CAPITAL_LOSS_OFFSET', amount: capitalLossOffset },
            ],
            specialTaxRate,
          ),
        ]
      : rateBaskets;

  const lossOf = (key: TaxBasketKey) => taxBaskets.find(({ basket }) => basket === key)?.loss ?? 0;
  // the securities income is in the regular-rate basket, or in the single one
  const securitiesBasketTax =
    rateBaskets.find(({ basket }) => basket !== 'PREFERRED_RATE')?.tax ?? 0;
  const foreignTaxCredit = Math.min(creditableForeignTax, securitiesBasketTax);
  const foreignTaxWithheld = securitiesIncomeForeignTax.reduce(
    (total, { foreignTax }) => total + Math.max(0, foreignTax),
    0,
  );
  let foreignTaxCreditLeft = foreignTaxCredit;
  const foreignTaxCreditByTaxCategory: { taxCategoryId: string; amount: number }[] = [];
  const foreignTaxCreditByIncome: number[] = [];
  securitiesIncomeForeignTax.forEach(({ withholdingTaxCategoryId }, index) => {
    const amount = Math.min(creditableForeignTaxByKind[index], foreignTaxCreditLeft);
    foreignTaxCreditLeft -= amount;
    const cents = Math.round(amount * 100) / 100;
    foreignTaxCreditByIncome.push(cents);
    if (withholdingTaxCategoryId && cents > 0) {
      foreignTaxCreditByTaxCategory.push({
        taxCategoryId: withholdingTaxCategoryId,
        amount: cents,
      });
    }
  });

  return {
    taxBaskets,
    currentTaxExpense: taxBaskets.reduce((total, { tax }) => total + tax, 0),
    taxableLoss: taxBaskets.reduce((total, { loss }) => total + loss, 0),
    taxableIncomeLoss: lossOf('PREFERRED_RATE') + lossOf('ALL'),
    specialTaxableIncomeLoss: lossOf('REGULAR_RATE'),
    capitalLossOffset,
    capitalLoss,
    foreignTaxCredit,
    foreignTaxCreditByTaxCategory,
    foreignTaxCreditByIncome,
    /** What `foreignTaxCredit` is made of: the foreign tax given, less what is over the Israeli tax */
    foreignTaxCreditComponents: [
      ...securitiesIncomeForeignTax.map(({ foreignTax, withholdingTaxCategoryId }) => ({
        kind: 'FOREIGN_TAX_WITHHELD',
        amount: Math.max(0, foreignTax),
        taxCategoryId: withholdingTaxCategoryId,
      })),
      takenOff('FOREIGN_TAX_NOT_CREDITED', foreignTaxWithheld - foreignTaxCredit),
    ] as (TaxReportComponentProto & { taxCategoryId?: string })[],
    mixedRateLoss:
      separateBaskets &&
      rateBaskets.some(({ loss }) => loss > 0) &&
      rateBaskets.some(({ tax }) => tax > 0),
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
 * A basket's tax uses the `CAPITAL` asset first, against its tax on a capital gain only; then the
 * asset of its own basket; then the `ALL` asset: the one booked in years the business had one
 * rate, and by the charges generated before baskets were kept apart. The asset of another rate's
 * basket is never used. In a year with one rate (the `ALL` basket), nothing keeps the two rates'
 * assets apart, so the year uses both.
 *
 * The asset is used at the amount it was booked at; a change in the tax rate between the loss year
 * and the year that uses it is not adjusted for.
 *
 * `incomeOffsetByLosses` is the year's income whose tax the used asset covers, for the baskets that
 * name their rate.
 */
export function computeDeferredTax({
  taxBaskets,
  openingDeferredTaxAsset,
}: {
  taxBaskets: readonly (Pick<TaxBasket, 'basket' | 'tax' | 'lossTax'> &
    Partial<Pick<TaxBasket, 'capitalGainTax' | 'rate'>>)[];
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
  for (const key of ['ALL', 'PREFERRED_RATE', 'REGULAR_RATE', 'CAPITAL'] as const) {
    left[key] = Math.max(0, openingDeferredTaxAsset[key] ?? 0);
  }

  const deferredTaxAssetCreated: DeferredTaxByBasket = {};
  const deferredTaxAssetUtilized: DeferredTaxByBasket = {};
  let tax = 0;
  let utilized = 0;
  let incomeOffsetByLosses = 0;
  for (const { basket, tax: basketTax, lossTax, capitalGainTax = 0, rate = 0 } of taxBaskets) {
    add(deferredTaxAssetCreated, basket, toCents(lossTax));
    tax += basketTax;
    let taxLeft = basketTax;
    const use = (asset: TaxBasketKey, upTo: number) => {
      const used = toCents(Math.min(taxLeft, upTo, left[asset] ?? 0));
      if (used <= 0) {
        return;
      }
      add(deferredTaxAssetUtilized, asset, used);
      left[asset] = toCents((left[asset] ?? 0) - used);
      taxLeft -= used;
      utilized += used;
    };
    use('CAPITAL', capitalGainTax);
    const assets: TaxBasketKey[] =
      basket === 'ALL' ? ['ALL', 'PREFERRED_RATE', 'REGULAR_RATE'] : [basket, 'ALL'];
    for (const asset of assets) {
      if (asset !== 'CAPITAL') {
        use(asset, taxLeft);
      }
    }
    if (rate > 0) {
      incomeOffsetByLosses += (basketTax - taxLeft) / rate;
    }
  }

  return {
    // a year that uses no asset keeps its tax as computed, unrounded as before
    currentTaxExpense: utilized > 0 ? Math.max(0, toCents(tax - utilized)) : tax,
    deferredTaxAssetCreated,
    deferredTaxAssetUtilized,
    incomeOffsetByLosses,
  };
}

/** The R&D for tax of `year` and the two years before it, each as booked (negative) */
export function researchAndDevelopmentForTaxByYear(
  year: number,
  decoratedLedgerByYear: Map<number, DecoratedLedgerRecord[]>,
  /** The reserves sort codes, or the ones of each of the three years when they differ by year */
  reservesSortCodes: ReadonlySet<number> | ((year: number) => ReadonlySet<number>),
  profitLossByYear: Map<number, ProfitLossReportAmounts> = new Map(),
): { year: number; amount: number }[] {
  return [year - 2, year - 1, year].map(rndYear => {
    let profitLossHelperReportAmounts = profitLossByYear.get(rndYear);
    if (!profitLossHelperReportAmounts) {
      const rndDecoratedLedgerRecords = decoratedLedgerByYear.get(rndYear) ?? [];
      profitLossHelperReportAmounts = getProfitLossReportAmounts(rndDecoratedLedgerRecords);
      profitLossByYear.set(rndYear, profitLossHelperReportAmounts);
    }

    const { amount } = researchAndDevelopmentForTax(
      profitLossHelperReportAmounts.researchAndDevelopmentExpenses,
      rndYear,
      typeof reservesSortCodes === 'function' ? reservesSortCodes(rndYear) : reservesSortCodes,
    );
    return { year: rndYear, amount };
  });
}

export function calculateCumulativeRnDExpenses(
  ...args: Parameters<typeof researchAndDevelopmentForTaxByYear>
): number {
  return researchAndDevelopmentForTaxByYear(...args).reduce((sum, { amount }) => sum + amount, 0);
}
