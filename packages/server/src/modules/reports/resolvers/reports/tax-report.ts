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
  addCommasToStringifiedInt,
  currentTenantYear,
  endOfTimelessYear,
  formatFinancialAmount,
  getCurrencySymbol,
  getTimelessDateYear,
  startOfTimelessYear,
} from '../../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import {
  DecoratedLedgerRecord,
  decorateLedgerRecords,
  getProfitLossReportAmounts,
} from '../../helpers/profit-and-loss.helper.js';
import { explainTaxReportYear } from '../../helpers/tax-report-explanations.helper.js';
import {
  businessTripsExcessExpensesWarnings,
  calculateYearTax,
  priorPeriodReliefWarnings,
} from '../../helpers/tax.helper.js';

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

  const fromYear = Math.min(...years) - 2; // Note: take 2 years before the earliest year requested, to calculate R&D spread over 3 years
  const toYear = Math.max(...years);
  const from = startOfTimelessYear(fromYear);
  const to = endOfTimelessYear(toYear);
  const ledgerRecords = await injector
    .get(LedgerProvider)
    .getLedgerRecordsByDates({ fromDate: from, toDate: to });

  const financialEntities = await injector.get(FinancialEntitiesProvider).getAllFinancialEntities();

  const financialEntitiesDict = new Map(financialEntities.map(entity => [entity.id, entity]));
  const classificationTimeline = await injector.get(ClassificationHistoryProvider).getTimeline();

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

  const yearlyReports: ResolversParentTypes['TaxReportYear'][] = [];
  for (const year of years) {
    const yearTax = await calculateYearTax(injector, year, decoratedLedgerByYear, profitLossByYear);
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
      tripsWithUncheckedRefunds,
      salaryExcessExpensesAmount,
      reserves,
      nontaxableLinkage,
      donations,
      priorPeriodAdjustments,
      priorPeriodReliefs,
      securitiesFairValue,
      adjustedProfitAmount,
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
      foreignTaxCreditWarnings,
      foreignTaxCreditNotes,
      mixedRateLoss,
      donationsTaxCredit,
    } = yearTax;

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
          tripsWithUncheckedRefunds,
        }),
        ...donationsTaxCredit.warnings,
        ...priorPeriodReliefWarnings(year, priorPeriodReliefs),
        ...foreignTaxCreditWarnings,
        ...foreignTaxCreditNotes,
      ],
      salaryExcessExpensesAmount,
      reserves,
      nontaxableLinkage,
      donations,
      priorPeriodAdjustments,
      securitiesFairValue,

      adjustedProfit: adjustedProfitAmount,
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
      explanations: explainTaxReportYear(yearTax, id => financialEntitiesDict.get(id)?.name),
    });
  }

  return {
    // The reference years are part of what the report holds.
    id: ['tax-report', reportYear, ...referenceYears].join('-'),
    report: yearlyReports.find(report => report.year === reportYear)!,
    reference: yearlyReports.filter(report => report.year !== reportYear),
  };
};

/** With two decimals at any size: `formatFinancialAmount` shows one agora as 0.0100 */
const formatToAgorot = (amount: number, currency: string) => {
  const formatted = formatFinancialAmount(amount, currency);
  return {
    ...formatted,
    formatted: `${getCurrencySymbol(formatted.currency)} ${addCommasToStringifiedInt(amount.toFixed(2))}`,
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
  priorPeriodAdjustments: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return {
      amount: formatFinancialAmount(parent.priorPeriodAdjustments.amount, defaultLocalCurrency),
      records: parent.priorPeriodAdjustments.records,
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
    return formatFinancialAmount(parent.adjustedProfit, defaultLocalCurrency);
  },
  taxableIncome: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.taxableIncome, defaultLocalCurrency);
  },
  explanations: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return parent.explanations.map(({ line, components }) => ({
      line,
      components: components.map(
        ({ kind, amount, reversed = false, name = null, year = null, base, rate = null }) => ({
          kind,
          amount: formatToAgorot(amount, defaultLocalCurrency),
          reversed,
          name,
          year,
          base: base == null ? null : formatToAgorot(base, defaultLocalCurrency),
          rate,
        }),
      ),
    }));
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
  annualTaxExpense: async (parent, _, { injector }) => {
    const { defaultLocalCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    return formatFinancialAmount(parent.annualTaxExpense, defaultLocalCurrency);
  },
};
