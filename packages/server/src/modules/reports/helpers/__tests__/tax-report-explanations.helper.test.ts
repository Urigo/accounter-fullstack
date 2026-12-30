import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import type { TaxReportLine } from '../../../../__generated__/types.js';
import type { AdminContext } from '../../../admin-context/types.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { STANDARD_SORT_CODE_TAX_TREATMENTS } from '../../../sort-codes/helpers/tax-treatment.helper.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import type { CommentaryProto } from '../../types.js';
import type { DecoratedLedgerRecord } from '../profit-and-loss.helper.js';
import { explainLine, explainTaxReportYear, sumComponents } from '../tax-report-explanations.helper.js';
import { calculateYearTax } from '../tax.helper.js';

/*
 * Every line of the tax report is explained by amounts that add up to it. All values are made up.
 */

vi.mock('../../../business-trips/resolvers/business-trip-summary.resolver.js', () => ({
  businessTripSummary: async (_: unknown, trip: { excess: number }) => ({
    rows: [{ type: 'TOTAL', excessExpenditure: { raw: trip.excess } }],
  }),
}));

const YEAR = 2025;

const ADMIN_CONTEXT = {
  ownerId: 'owner',
  general: {
    taxCategories: {
      fineTaxCategoryId: 'fines',
      untaxableGiftsTaxCategoryId: 'gifts',
      salaryExcessExpensesTaxCategoryId: 'salary-excess',
      donationsTaxCategoryId: 'donations',
    },
  },
  foreignSecurities: {
    taxCategories: {
      FOREIGN_SECURITIES_FAIR_VALUE_GAIN: 'fair-value',
      FOREIGN_SECURITIES_SALE_GAIN: 'securities-sale',
      FOREIGN_SECURITIES_SALE_LOSS: 'securities-sale',
      FOREIGN_DIVIDEND_INCOME: 'dividends',
      FOREIGN_DIVIDEND_WITHHOLDING_TAX: 'dividends-withheld',
    },
  },
} as unknown as AdminContext;

function mockInjector(taxRate: number): Injector {
  const providers = new Map<unknown, unknown>([
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    [
      CorporateTaxesProvider,
      {
        getCorporateTaxByCorporateIdAndDate: async () => ({
          tax_rate: String(taxRate),
          original_tax_rate: '23',
        }),
      },
    ],
    [
      BusinessTripsProvider,
      {
        getBusinessTripsByDates: async () => [
          { id: 'trip-1', name: 'Lisbon', excess: 1200.255 },
          { id: 'trip-2', name: 'Oslo', excess: 310.4 },
        ],
        getUndatedBusinessTripsWithLedgerByDates: async () => [],
        getBusinessTripsCrossingDates: async () => [],
      },
    ],
    [
      TaxCategoriesProvider,
      {
        getAllTaxCategories: async () =>
          ['excluded'].map(id => ({ id, tax_excluded: true })),
      },
    ],
    [
      SortCodesProvider,
      {
        getSortCodesByOwnerIdLoader: {
          load: async () =>
            [...STANDARD_SORT_CODE_TAX_TREATMENTS].map(([key, tax_treatment]) => ({
              key,
              tax_treatment,
            })),
        },
      },
    ],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

let recordId = 0;
/** An expense (positive) or an income (negative) of an account, against the bank */
function booked(account: string, sortCode: number, amount: number): DecoratedLedgerRecord {
  const [debit, credit] =
    amount >= 0
      ? [{ id: account, sortCode }, { id: 'bank', sortCode: 100 }]
      : [{ id: 'bank', sortCode: 100 }, { id: account, sortCode }];
  return {
    id: `record-${++recordId}`,
    debit_entity1: debit.id,
    debit_entity_sort_code1: debit.sortCode,
    debit_local_amount1: String(Math.abs(amount)),
    credit_entity1: credit.id,
    credit_entity_sort_code1: credit.sortCode,
    credit_local_amount1: String(Math.abs(amount)),
  } as unknown as DecoratedLedgerRecord;
}

const ADJUSTMENTS = [
  booked('rnd', 930, 60_000.1),
  booked('excluded', 922, 700),
  booked('excluded', 945, 450.5),
  booked('excluded', 990, 80),
  booked('fines', 940, 333.33),
  booked('gifts', 940, 210),
  booked('salary-excess', 940, 99.99),
  booked('vacation-reserve', 931, 4000),
  booked('fair-value', 990, -1500),
  booked('deposit-interest', 991, -8000),
];

type Scenario = { revenue: number; securitiesSale: number; dividends: number; donations: number;
  /** A cost taken from the income of the regular rate */ regularRateCost?: number };

const SCENARIOS: Record<string, Scenario> = {
  'a profit': { revenue: 400_000, securitiesSale: 2500, dividends: 0, donations: 5000 },
  'a loss': { revenue: 10_000, securitiesSale: 2500, dividends: 0, donations: 5000 },
  'a loss with a capital loss': {
    revenue: 10_000,
    securitiesSale: -20_000,
    dividends: 3000,
    donations: 0,
  },
  'a profit with a capital loss': {
    revenue: 400_000,
    securitiesSale: -20_000,
    dividends: 9000,
    donations: 300_000,
  },
  'a loss at both rates': {
    revenue: 10_000,
    securitiesSale: 0,
    dividends: 0,
    donations: 0,
    regularRateCost: 30_000,
  },
};

async function yearOf(scenario: Scenario, taxRate: number) {
  const ledger = [
    ...ADJUSTMENTS,
    booked('revenue', 800, -scenario.revenue),
    booked('securities-sale', 991, -scenario.securitiesSale),
    booked('dividends', 991, -scenario.dividends),
    booked('capital-loss-on-equipment', 991, scenario.regularRateCost ?? 0),
    booked('dividends-withheld', 992, scenario.dividends * 0.15),
    booked('donations', 940, scenario.donations),
  ];
  const yearTax = await calculateYearTax(
    mockInjector(taxRate),
    YEAR,
    new Map([
      [YEAR - 2, [booked('rnd', 930, 10_000)]],
      [YEAR - 1, [booked('rnd', 930, 25_000.01)]],
      [YEAR, ledger],
    ]),
    undefined,
    ADMIN_CONTEXT,
  );
  const explanations = explainTaxReportYear(yearTax, id => `Name of ${id}`);
  const componentsOf = (line: TaxReportLine) =>
    explanations.find(explanation => explanation.line === line)!.components;
  return { yearTax, componentsOf, explanations };
}

type YearTax = Awaited<ReturnType<typeof yearOf>>['yearTax'];

/** The figure the report shows on each explained line */
const FIGURES: Record<TaxReportLine, (yearTax: YearTax) => number> = {
  RESEARCH_AND_DEVELOPMENT_FOR_TAX: year => year.researchAndDevelopmentExpensesForTax,
  BUSINESS_TRIPS_EXCESS: year => year.businessTripsExcessExpensesAmount,
  // as TaxReportYear.adjustedProfit
  ADJUSTED_PROFIT: year => year.taxableIncomeAmount + year.specialTaxableIncome.amount,
  TAXABLE_INCOME: year => year.taxableIncomeAmount,
  TAXABLE_LOSS: year => year.taxableLoss,
  TAXABLE_INCOME_LOSS: year => year.taxableIncomeLoss,
  SPECIAL_TAXABLE_INCOME_LOSS: year => year.specialTaxableIncomeLoss,
  CAPITAL_LOSS: year => year.capitalLoss,
  CAPITAL_LOSS_OFFSET: year => year.capitalLossOffset,
  DONATIONS_TAX_CREDIT: year => year.donationsTaxCredit.credit,
  UNCREDITED_DONATIONS: year => year.donationsTaxCredit.uncreditedDonations,
  ANNUAL_TAX_EXPENSE: year => year.currentTaxExpense,
  FOREIGN_TAX_CREDIT: year => year.foreignTaxCredit,
};

const CASES = Object.keys(SCENARIOS).flatMap(name =>
  [23, 7.5].map(taxRate => [name, taxRate] as const),
);

describe('the explanations of the tax report', () => {
  it.each(CASES)('add up to every line of a year with %s, at %d%%', async (name, taxRate) => {
    const { yearTax, explanations } = await yearOf(SCENARIOS[name]!, taxRate);
    expect(explanations.map(({ line }) => line).sort()).toEqual(Object.keys(FIGURES).sort());
    for (const { line, components } of explanations) {
      const figure = FIGURES[line](yearTax);
      expect(sumComponents(components), line).toBeCloseTo(Number(figure.toFixed(2)), 6);
    }

    // the lines made of ledger records are explained by their sort codes and accounts
    const commentaries: Record<string, CommentaryProto> = {
      profitBeforeTax: yearTax.profitAndLoss.profitBeforeTax,
      researchAndDevelopment: yearTax.researchAndDevelopment,
      fines: yearTax.fines,
      untaxableGifts: yearTax.untaxableGifts,
      reserves: yearTax.reserves,
      nontaxableLinkage: yearTax.nontaxableLinkage,
      donations: yearTax.donations,
      securitiesFairValue: yearTax.securitiesFairValue,
      specialTaxableIncome: yearTax.specialTaxableIncome,
    };
    for (const [line, { amount, records }] of Object.entries(commentaries)) {
      const sortCodes = records.reduce((sum, record) => sum + record.amount, 0);
      const accounts = records
        .flatMap(record => record.records)
        .reduce((sum, record) => sum + record.amount, 0);
      expect(sortCodes, line).toBeCloseTo(amount, 6);
      expect(accounts, line).toBeCloseTo(amount, 6);
    }
  });

  it('covers every line with an amount in at least one of the cases', async () => {
    const years = await Promise.all(CASES.map(([name, rate]) => yearOf(SCENARIOS[name]!, rate)));
    for (const [line, figure] of Object.entries(FIGURES)) {
      expect(
        years.some(({ yearTax }) => Math.abs(figure(yearTax)) > 1),
        line,
      ).toBe(true);
    }
  });

  it('explains the loss by the two incomes that make it, with their signs turned', async () => {
    const { yearTax, componentsOf } = await yearOf(SCENARIOS['a loss']!, 23);
    expect(yearTax.taxableLoss).toBeGreaterThan(0);
    const shown = componentsOf('TAXABLE_LOSS').filter(({ amount }) => amount !== 0);
    expect(shown).toEqual([
      {
        kind: 'TAXABLE_INCOME',
        amount: Number((-yearTax.taxableIncomeAmount).toFixed(2)),
        reversed: true,
      },
      { kind: 'SPECIAL_TAXABLE_INCOME', amount: -10_500, reversed: true },
    ]);
  });

  it('names no rounding where there is a real difference', () => {
    const third = { kind: 'RESEARCH_AND_DEVELOPMENT_THIRD', amount: 100 / 3 } as const;
    expect(explainLine('ADJUSTED_PROFIT', 100, [third, third, third]).components.at(-1)).toEqual({
      kind: 'ROUNDING',
      amount: 0.01,
    });
    expect(explainLine('ADJUSTED_PROFIT', 101, [third, third, third]).components).toHaveLength(3);
  });
});
