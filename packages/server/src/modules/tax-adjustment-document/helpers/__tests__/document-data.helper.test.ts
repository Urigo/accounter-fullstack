import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { loadDocumentInput } from '../document-data.helper.js';
import { readySettings } from './document-fixture.js';

const DONATIONS_WARNING = 'The donations of 2025 earn no tax credit';
const FOREIGN_TAX_WARNING = 'The foreign tax credit of 2025 may be wrong';

vi.mock('../../../reports/helpers/company-identity.helper.js', () => ({
  loadCompanyIdentity: async () => ({ companyName: 'Example Ltd', fileNumber: '500000000' }),
}));
vi.mock('../../../reports/helpers/shaam6111.helper.js', () => ({
  getShaam6111Data: async () => {
    throw new Error('not part of this test');
  },
}));
vi.mock('../../../reports/helpers/annual-tax-data.helper.js', () => {
  const line = { amount: 0, records: [] };
  return {
    loadAnnualTaxData: async () => ({
      profitLoss: { profitBeforeTax: line },
      researchAndDevelopmentAddBack: 0,
      taxAmounts: {
        fines: line,
        untaxableGifts: line,
        reserves: line,
        nontaxableLinkage: line,
        securitiesFairValue: line,
        donations: { amount: 150, records: [] },
        priorPeriodAdjustments: { amount: 40, records: [] },
        priorPeriodReliefs: { foreignTax: 40, israeliTax: 0, donations: 0, researchAndDevelopment: 0, securitiesLoss: 0 },
        specialTaxableIncome: line,
        securitiesCapitalResult: line,
        unsummarisedBusinessTrips: ['Example trip'],
        yearEndBusinessTripsLeftOut: [],
        donationsTaxCredit: { warnings: [DONATIONS_WARNING] },
        foreignTaxCreditWarnings: [FOREIGN_TAX_WARNING],
        foreignTaxCreditNotes: ['Israeli tax is a payment on account'],
      },
    }),
  };
});

describe('loadDocumentInput', () => {
  it('takes the prior-period adjustments from the tax report', async () => {
    const { amounts } = await loadDocumentInput({} as Injector, {
      ownerId: 'owner',
      year: 2025,
      settings: readySettings(2025),
    });
    expect(amounts.priorPeriodAdjustments).toBe(40);
  });

  it("passes on the tax report's warnings, without its notes", async () => {
    const { warnings } = await loadDocumentInput({} as Injector, {
      ownerId: 'owner',
      year: 2025,
      settings: readySettings(2025),
    });
    expect(warnings).toEqual([
      expect.stringContaining('Example trip'),
      DONATIONS_WARNING,
      expect.stringContaining('40 of foreign tax withheld'),
      FOREIGN_TAX_WARNING,
    ]);
  });
});
