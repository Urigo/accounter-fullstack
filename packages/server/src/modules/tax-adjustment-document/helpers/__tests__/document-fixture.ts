import { buildTaxAdjustmentEntries } from '../../../reports/helpers/shaam6111-computation.helper.js';
import type { DocumentAmounts, DocumentInput } from '../document-builder.helper.js';
import { starterDocumentSettings, type DocumentSettings } from '../settings.helper.js';

/** Dummy data only: an invented company, invented amounts. */

export const NO_AMOUNTS: DocumentAmounts = {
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
};

/**
 * A year of a company under a preferred rate: profit 1,000,000; added 300,000 of R&D as booked,
 * 1,500 of fines and 2,500.40 of trips; deducted 200,000 of R&D for tax and 4,000.40 of reserves;
 * taxable income 1,100,000, of which 40,000 is taxed apart.
 */
export const AMOUNTS: DocumentAmounts = {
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

/** Lines 100 and 500 as form 6111 itself computes them from the same amounts. */
export function form6111Of(amounts: DocumentAmounts): NonNullable<DocumentInput['form6111']> {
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

export function documentInput(overrides: Partial<DocumentInput> = {}): DocumentInput {
  const year = overrides.year ?? 2025;
  const amounts = overrides.amounts ?? AMOUNTS;
  return {
    ownerId: '00000000-0000-0000-0000-000000000001',
    year,
    settings: readySettings(year),
    company: { name: 'חברה לדוגמה בע"מ', registrationNumber: '500000000' },
    amounts,
    warnings: [],
    // a form 6111 that reports the same two figures, unless a test gives another
    form6111: {
      profit: Math.round(amounts.profitBeforeTax) || 0,
      taxableIncome: Math.round(amounts.taxableIncome + amounts.specialTaxableIncome) || 0,
    },
    ...overrides,
  };
}
