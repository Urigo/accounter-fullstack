import {
  computeForm1344,
  lossColumnOf,
  type Form1344Amounts,
} from '../../../report-1344/domain/form-1344.js';
import { form1344BooksOf } from '../../../report-1344/helpers/report-1344.helper.js';
import { buildTaxAdjustmentEntries } from '../../../reports/helpers/shaam6111-computation.helper.js';
import { computeCurrentTax } from '../../../reports/helpers/tax.helper.js';
import type {
  DocumentAmounts,
  DocumentBasket,
  DocumentForm1344,
  DocumentInput,
} from '../document-builder.helper.js';
import { starterDocumentSettings, type DocumentSettings } from '../settings.helper.js';

/** Dummy data only: an invented company, invented amounts. */

/** The amounts of a year with what the tax computation makes its baskets from. */
export type YearAmounts = DocumentAmounts & {
  taxRate: number;
  specialTaxRate: number;
  /** The result of securities sales, a part of `specialTaxableIncome`; negative is a loss */
  capitalResult: number;
  /** The securities dividends and interest, a part of `specialTaxableIncome` */
  securitiesIncome: number;
};

export const NO_AMOUNTS: YearAmounts = {
  profitBeforeTax: 0,
  researchAndDevelopmentAddBack: 0,
  researchAndDevelopmentForTax: 0,
  fines: 0,
  untaxableGifts: 0,
  businessTripsExcess: 0,
  salaryExcess: 0,
  reserves: 0,
  nontaxableLinkage: 0,
  securitiesFairValue: 0,
  donations: 0,
  priorPeriodAdjustments: 0,
  taxableIncome: 0,
  taxRate: 0.23,
  specialTaxableIncome: 0,
  specialTaxRate: 0.23,
  capitalResult: 0,
  securitiesIncome: 0,
};

/**
 * A year of a company under a preferred rate: profit 1,000,000; added 300,000 of R&D as booked,
 * 1,500 of fines and 2,500.40 of trips; deducted 200,000 of R&D for tax and 4,000.40 of reserves;
 * taxable income 1,100,000, of which 40,000 is taxed apart.
 */
export const AMOUNTS: YearAmounts = {
  ...NO_AMOUNTS,
  profitBeforeTax: 1_000_000,
  researchAndDevelopmentAddBack: 300_000,
  researchAndDevelopmentForTax: -200_000,
  fines: 1500,
  businessTripsExcess: 2500.4,
  reserves: -4000.4,
  taxableIncome: 1_060_000,
  taxRate: 0.075,
  specialTaxableIncome: 40_000,
  specialTaxRate: 0.23,
};

/** Settings of a document that is ready: reviewed, signed and dated after the year's end. */
export function readySettings(year = 2025): DocumentSettings {
  const starter = starterDocumentSettings();
  return {
    ...starter,
    letter: {
      ...starter.letter,
      signerName: 'Example & Co.',
      signerTitle: 'רואי חשבון',
      date: `${year + 1}-03-15`,
      reviewed: true,
    },
    signature: {
      date: `${year + 1}-03-15`,
      signatories: [{ name: 'Dana Example', title: 'דירקטור' }],
    },
  };
}

const taxOf = (amounts: YearAmounts) =>
  computeCurrentTax({
    taxableIncomeAmount: amounts.taxableIncome,
    taxRate: amounts.taxRate,
    specialTaxableIncomeAmount: amounts.specialTaxableIncome,
    specialTaxRate: amounts.specialTaxRate,
    capitalResultAmount: amounts.capitalResult,
    capitalLossOffsetRoom: amounts.securitiesIncome,
  });

/** The baskets the tax computation itself makes of the amounts. */
export function basketsOf(amounts: YearAmounts): DocumentBasket[] {
  const { taxBaskets, capitalLossOffset } = taxOf(amounts);
  return taxBaskets.map(({ basket, income, rate }) => ({
    basket,
    income,
    rate,
    ...(basket === 'CAPITAL' ? { offsetInYear: capitalLossOffset } : {}),
  }));
}

/**
 * Form 1344 as the form itself computes it from the same amounts. Row 1 of the columns a loss can be
 * in is typed as 0, unless `typed` says otherwise: there are no losses of earlier years.
 */
export function form1344Of(
  amounts: YearAmounts,
  typed: Form1344Amounts = {
    'BUSINESS.OPENING': 0,
    'TECHNOLOGY_ENTERPRISE.OPENING': 0,
    'CAPITAL.OPENING': 0,
  },
  technologyEnterprise = false,
  /** the books carry a deferred tax asset from an earlier loss year */
  deferredTaxAssetCarriedIn = false,
): DocumentForm1344 {
  const tax = taxOf(amounts);
  const books = form1344BooksOf(
    { ...tax, securitiesCapitalResult: { amount: amounts.capitalResult, records: [] } },
    {
      technologyEnterprise,
      deferredTaxAssetCarriedIn,
      lastYearCarried: {},
      lastYear1214Amounts: {},
      form1214Amounts: {},
    },
  );
  const { columns, issues } = computeForm1344(books, typed, null);
  return {
    columns,
    columnOf: Object.fromEntries(
      tax.taxBaskets.map(({ basket }) => [basket, lossColumnOf(basket, { technologyEnterprise })]),
    ),
    openingMissing: issues.some(({ code }) => code === 'OPENING_MISSING'),
  };
}

/** Lines 100 and 500 as form 6111 itself computes them from the same amounts. */
export function form6111Of(amounts: YearAmounts): NonNullable<DocumentInput['form6111']> {
  const { businessTripsExcess, salaryExcess, ...same } = amounts;
  const entries = buildTaxAdjustmentEntries({
    ...same,
    businessTripsExcessExpenses: businessTripsExcess,
    salaryExcessExpenses: salaryExcess,
    hasPreferredTaxRate: false,
  });
  const line = (code: number) => entries.find(entry => entry.code === code)!.amount;
  return { profit: line(100), taxableIncome: line(500) };
}

export function documentInput({
  amounts = AMOUNTS,
  ...overrides
}: Partial<Omit<DocumentInput, 'amounts'>> & { amounts?: YearAmounts } = {}): DocumentInput {
  const year = overrides.year ?? 2025;
  return {
    ownerId: '00000000-0000-0000-0000-000000000001',
    year,
    settings: readySettings(year),
    company: { name: 'חברה לדוגמה בע"מ', registrationNumber: '500000000' },
    amounts,
    baskets: basketsOf(amounts),
    warnings: [],
    // a form 6111 that reports the same two figures, unless a test gives another
    form6111: {
      profit: Math.round(amounts.profitBeforeTax) || 0,
      taxableIncome: Math.round(amounts.taxableIncome + amounts.specialTaxableIncome) || 0,
    },
    form1344: form1344Of(amounts),
    ...overrides,
  };
}
