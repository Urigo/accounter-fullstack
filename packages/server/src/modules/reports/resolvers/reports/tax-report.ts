import { GraphQLError } from 'graphql';
import type {
  QueryTaxReportArgs,
  RequireFields,
  ResolverFn,
  ResolversParentTypes,
  ResolversTypes,
  TaxReportYearResolvers,
} from '../../../../__generated__/types.js';
import {
  currentTenantYear,
  endOfTimelessYear,
  formatFinancialAmount,
  getTimelessDateYear,
  timelessDateFromParts,
} from '../../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import {
  carriedLossesWarnings,
  loadCarriedLosses,
  NO_CARRIED_LOSSES,
  taxAfterCarriedLosses,
} from '../../helpers/carried-losses.helper.js';
import {
  DecoratedLedgerRecord,
  decorateLedgerRecords,
  getProfitLossReportAmounts,
} from '../../helpers/profit-and-loss.helper.js';
import { businessTripsExcessExpensesWarnings, calculateYearTax } from '../../helpers/tax.helper.js';

export const taxReport: ResolverFn<
  ResolversTypes['TaxReport'],
  ResolversParentTypes['Query'],
  GraphQLModules.Context,
  RequireFields<QueryTaxReportArgs, 'referenceYears' | 'reportYear'>
> = async (_, { reportYear, referenceYears }, context) => {
  const { injector } = context;
  referenceYears = referenceYears.filter(year => year !== reportYear);
  const years = [reportYear, ...referenceYears];
  years.map(year => {
    if (year < 2000 || year > currentTenantYear()) {
      throw new GraphQLError('Invalid year');
    }
  });

  const toYear = Math.max(...years);
  // from the start of the books: a loss of any earlier year may be carried into the years requested
  const from = timelessDateFromParts(1990, 1, 1);
  const to = endOfTimelessYear(toYear);
  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const ledgerRecords = await injector
    .get(LedgerProvider)
    .getLedgerRecordsByDates({ fromDate: from, toDate: to });

  const financialEntities = await injector.get(FinancialEntitiesProvider).getAllFinancialEntities();

  const financialEntitiesDict = new Map(financialEntities.map(entity => [entity.id, entity]));
  const classificationTimeline = await injector.get(ClassificationHistoryProvider).getTimeline();

  const ledgerYears = ledgerRecords.map(record => getTimelessDateYear(record.invoice_date));
  const firstLedgerYear = ledgerYears.reduce<number | null>(
    (first, year) => (first === null ? year : Math.min(first, year)),
    null,
  );
  // 2 years before the earliest year computed, for the R&D spread over 3 years
  const fromYear = Math.min(...years, firstLedgerYear ?? toYear) - 2;
  const decoratedLedgerByYear = new Map<number, DecoratedLedgerRecord[]>();
  for (let year = fromYear; year <= toYear; year++) {
    decoratedLedgerByYear.set(year, []);
  }

  ledgerRecords.map(record => {
    const year = getTimelessDateYear(record.invoice_date);
    // with the sort codes the entities had in the record's tax year
    const [decoratedRecord] = decorateLedgerRecords(
      [record],
      classificationTimeline.entitiesByIdAt(financialEntitiesDict, year),
    );
    decoratedLedgerByYear.get(year)?.push(decoratedRecord);
  });

  const profitLossByYear = new Map<number, ReturnType<typeof getProfitLossReportAmounts>>();
  const taxByYear = new Map<number, ReturnType<typeof calculateYearTax>>();
  const taxOfYear = (year: number) =>
    taxByYear.getOrInsertComputed(year, () =>
      calculateYearTax(injector, year, decoratedLedgerByYear, profitLossByYear, adminContext),
    );
  const carriedLosses = await loadCarriedLosses(injector, {
    adminContext,
    firstLedgerYear,
    lastYear: toYear,
    taxOfYear,
  });

  const yearlyReports: ResolversParentTypes['TaxReportYear'][] = [];
  for (const year of years) {
    const tax = await taxOfYear(year);
    const {
      profitAndLoss: { profitBeforeTax },
      researchAndDevelopment,
      researchAndDevelopmentAddBack,
      researchAndDevelopmentExpensesForTax,
      fines,
      untaxableGifts,
      businessTripsExcessExpensesAmount,
      unsummarisedBusinessTrips,
      yearEndBusinessTripsLeftOut,
      salaryExcessExpensesAmount,
      reserves,
      nontaxableLinkage,
      donations,
      securitiesFairValue,
      taxableIncomeAmount,
      taxRate,
      specialTaxableIncome,
      specialTaxRate,
      currentTaxExpense,
      taxableLoss,
      taxableIncomeLoss,
      specialTaxableIncomeLoss,
      capitalLossOffset,
      capitalLoss,
      foreignTaxCredit,
      mixedRateLoss,
      donationsTaxCredit,
    } = tax;
    const yearCarriedLosses = carriedLosses.byYear.get(year) ?? NO_CARRIED_LOSSES;

    yearlyReports.push({
      year,
      profitBeforeTax,
      researchAndDevelopmentExpensesByRecords: {
        amount: researchAndDevelopmentAddBack,
        records: researchAndDevelopment.records.map(record => ({
          ...record,
          amount: record.amount * -1,
          records: record.records.map(subRecord => ({
            ...subRecord,
            amount: subRecord.amount * -1,
          })),
        })),
      },
      researchAndDevelopmentExpensesForTax,
      fines,
      untaxableGifts,
      businessTripsExcessExpensesAmount,
      warnings: [
        ...businessTripsExcessExpensesWarnings(year, {
          unsummarisedBusinessTrips,
          yearEndBusinessTripsLeftOut,
        }),
        ...donationsTaxCredit.warnings,
        ...carriedLossesWarnings(year, carriedLosses, {
          taxBaskets: tax.taxBaskets,
          ledgerLock: adminContext.ledgerLock,
          recordsBefore: ledgerRecords.filter((_, index) => ledgerYears[index] < year),
          deferredTaxAssetTaxCategoryId: adminContext.authorities.deferredTaxAssetTaxCategoryId,
        }),
      ],
      salaryExcessExpensesAmount,
      reserves,
      nontaxableLinkage,
      donations,
      securitiesFairValue,

      taxableIncome: taxableIncomeAmount,
      taxRate,
      specialTaxableIncome,
      specialTaxRate,
      donationsTaxCredit: donationsTaxCredit.credit,
      uncreditedDonations: donationsTaxCredit.uncreditedDonations,
      annualTaxExpense: currentTaxExpense,
      taxableLoss,
      taxableIncomeLoss,
      specialTaxableIncomeLoss,
      capitalLossOffset,
      capitalLoss,
      foreignTaxCredit,
      mixedRateLoss,
      carriedLosses: yearCarriedLosses.losses,
      taxAfterCarriedLosses: taxAfterCarriedLosses(year, tax, yearCarriedLosses),
    });
  }

  return {
    // The reference years are part of what the report holds.
    id: ['tax-report', reportYear, ...referenceYears].join('-'),
    report: yearlyReports.find(report => report.year === reportYear)!,
    reference: yearlyReports.filter(report => report.year !== reportYear),
  };
};

export const taxReportYearMapper: TaxReportYearResolvers = {
  id: parent => `profit-and-loss-year-${parent.year}`,
  year: parent => parent.year,
  profitBeforeTax: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return {
      amount: formatFinancialAmount(parent.profitBeforeTax.amount, defaultLocalCurrency),
      records: parent.profitBeforeTax.records,
    };
  },
  researchAndDevelopmentExpensesByRecords: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return {
      amount: formatFinancialAmount(
        parent.researchAndDevelopmentExpensesByRecords.amount,
        defaultLocalCurrency,
      ),
      records: parent.researchAndDevelopmentExpensesByRecords.records,
    };
  },
  researchAndDevelopmentExpensesForTax: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.researchAndDevelopmentExpensesForTax, defaultLocalCurrency);
  },
  fines: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return {
      amount: formatFinancialAmount(parent.fines.amount, defaultLocalCurrency),
      records: parent.fines.records,
    };
  },
  untaxableGifts: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return {
      amount: formatFinancialAmount(parent.untaxableGifts.amount, defaultLocalCurrency),
      records: parent.untaxableGifts.records,
    };
  },
  businessTripsExcessExpensesAmount: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.businessTripsExcessExpensesAmount, defaultLocalCurrency);
  },
  salaryExcessExpensesAmount: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.salaryExcessExpensesAmount, defaultLocalCurrency);
  },
  reserves: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return {
      amount: formatFinancialAmount(parent.reserves.amount, defaultLocalCurrency),
      records: parent.reserves.records,
    };
  },
  nontaxableLinkage: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return {
      amount: formatFinancialAmount(parent.nontaxableLinkage.amount, defaultLocalCurrency),
      records: parent.nontaxableLinkage.records,
    };
  },
  donations: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return {
      amount: formatFinancialAmount(parent.donations.amount, defaultLocalCurrency),
      records: parent.donations.records,
    };
  },
  securitiesFairValue: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return {
      amount: formatFinancialAmount(parent.securitiesFairValue.amount, defaultLocalCurrency),
      records: parent.securitiesFairValue.records,
    };
  },
  // the lines above taxable income add up to this: taxable income is what is left of it once the
  // income taxed apart is taken out
  adjustedProfit: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(
      parent.taxableIncome + parent.specialTaxableIncome.amount,
      defaultLocalCurrency,
    );
  },
  taxableIncome: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.taxableIncome, defaultLocalCurrency);
  },
  taxRate: parent => parent.taxRate,
  specialTaxableIncome: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return {
      amount: formatFinancialAmount(parent.specialTaxableIncome.amount, defaultLocalCurrency),
      records: parent.specialTaxableIncome.records,
    };
  },
  specialTaxRate: parent => parent.specialTaxRate,
  taxableLoss: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.taxableLoss, defaultLocalCurrency);
  },
  taxableIncomeLoss: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.taxableIncomeLoss, defaultLocalCurrency);
  },
  specialTaxableIncomeLoss: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.specialTaxableIncomeLoss, defaultLocalCurrency);
  },
  capitalLossOffset: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.capitalLossOffset, defaultLocalCurrency);
  },
  capitalLoss: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.capitalLoss, defaultLocalCurrency);
  },
  foreignTaxCredit: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.foreignTaxCredit, defaultLocalCurrency);
  },
  donationsTaxCredit: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.donationsTaxCredit, defaultLocalCurrency);
  },
  uncreditedDonations: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.uncreditedDonations, defaultLocalCurrency);
  },
  carriedLosses: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return parent.carriedLosses.map(({ basket, opening, openingTyped, used, added, closing }) => ({
      id: `carried-loss-${parent.year}-${basket}`,
      kind: basket,
      opening: formatFinancialAmount(opening, defaultLocalCurrency),
      openingTyped,
      used: formatFinancialAmount(used, defaultLocalCurrency),
      added: formatFinancialAmount(added, defaultLocalCurrency),
      closing: formatFinancialAmount(closing, defaultLocalCurrency),
    }));
  },
  taxAfterCarriedLosses: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.taxAfterCarriedLosses, defaultLocalCurrency);
  },
  annualTaxExpense: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.annualTaxExpense, defaultLocalCurrency);
  },
};
