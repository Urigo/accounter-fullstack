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
      ownerId: 'owner',
      year: 2025,
      ledgerByYear: new Map(),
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
        capitalLossOffset: 25,
        taxBaskets: [
          { basket: 'ALL', income: 800, rate: 0.23 },
          { basket: 'CAPITAL', income: -75, rate: 0.23 },
        ],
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
  it('takes the baskets of the tax computation, and goes on without forms 6111 and 1344', async () => {
    const input = await loadDocumentInput({} as Injector, {
      ownerId: 'owner',
      year: 2025,
      settings: readySettings(2025),
    });
    expect(input.baskets).toEqual([
      { basket: 'ALL', income: 800, rate: 0.23 },
      { basket: 'CAPITAL', income: -75, rate: 0.23, offsetInYear: 25 },
    ]);
    expect(input.form6111).toBeNull();
    expect(input.form1344).toBeNull();
  });

  it("reads the losses of the year's form 1344, with what a person typed on it", async () => {
    const load = async () => null;
    const injector = {
      get: () => ({
        adminContextByOwnerIdLoader: { load },
        getRegimesByOwnerIdLoader: { load: async () => [] },
        getProfileByOwnerAndYearLoader: {
          load: async () => ({ amounts: { 'CAPITAL.OPENING': 7 }, other_loss_details: null }),
        },
      }),
    } as unknown as Injector;
    const { form1344 } = await loadDocumentInput(injector, {
      ownerId: 'owner',
      year: 2025,
      settings: readySettings(2025),
    });
    expect(form1344?.columnOf).toEqual({ ALL: 'BUSINESS', CAPITAL: 'CAPITAL' });
    const capital = form1344?.columns.find(({ column }) => column === 'CAPITAL');
    expect(capital).toMatchObject({ field1214: '225', opening: { amount: 7, source: 'MANUAL' } });
  });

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
