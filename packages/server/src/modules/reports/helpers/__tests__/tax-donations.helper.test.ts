import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../../admin-context/types.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { STANDARD_SORT_CODE_TAX_TREATMENTS } from '../../../sort-codes/helpers/tax-treatment.helper.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import type { DecoratedLedgerRecord } from '../profit-and-loss.helper.js';
import { calculateTaxAmounts } from '../tax.helper.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';

/*
 * Donations are not a deductible expense: they earn a section 46 credit instead. The credit is not
 * computed yet, so the donations category of the admin context is collected for 6111 line 183 but
 * kept out of taxable income (adding it back without the credit would overstate the tax). All
 * values are made up.
 */

const DONATIONS = 'tax-category-donations';
const INCOME = 'tax-category-income';
const BANK = 'bank-account';

function adminContext(donationsTaxCategoryId: string | null): AdminContext {
  return {
    ownerId: 'owner',
    general: { taxCategories: { donationsTaxCategoryId } },
    foreignSecurities: { taxCategories: {} },
  } as unknown as AdminContext;
}

function mockInjector(sessionContext: AdminContext): Injector {
  const providers = new Map<unknown, unknown>([
    // no classification was ever changed from a tax year on
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    [AdminContextProvider, { getVerifiedAdminContext: async () => sessionContext }],
    [
      CorporateTaxesProvider,
      {
        getCorporateTaxByCorporateIdAndDate: async () => ({ tax_rate: '23', original_tax_rate: '23' }),
      },
    ],
    [
      BusinessTripsProvider,
      {
        getBusinessTripsByDates: async () => [],
        getUndatedBusinessTripsWithLedgerByDates: async () => [], getBusinessTripsCrossingDates: async () => [],
      },
    ],
    [TaxCategoriesProvider, { getAllTaxCategories: async () => [] }],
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

/** A record debiting one entity and crediting another, in shekels */
function record(debit: string, credit: string, amount: number): DecoratedLedgerRecord {
  const sortCode = (entity: string) => (entity === BANK ? 100 : entity === INCOME ? 800 : 900);
  return {
    debit_entity1: debit,
    credit_entity1: credit,
    debit_local_amount1: String(amount),
    credit_local_amount1: String(amount),
    debit_entity_sort_code1: sortCode(debit),
    credit_entity_sort_code1: sortCode(credit),
  } as unknown as DecoratedLedgerRecord;
}

const RECORDS = [record(BANK, INCOME, 1000), record(DONATIONS, BANK, 200)];
// the books' profit is after the donation
const PROFIT_BEFORE_TAX = 800;

describe('calculateTaxAmounts with donations', () => {
  it('collects donations without adding them back to taxable income', async () => {
    const result = await calculateTaxAmounts(
      mockInjector(adminContext(DONATIONS)),
      2025,
      RECORDS,
      0,
      0,
      PROFIT_BEFORE_TAX,
    );

    expect(result.donations.amount).toBeCloseTo(200, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(800, 6);
  });

  it('collects nothing when no donations category is set', async () => {
    const result = await calculateTaxAmounts(
      mockInjector(adminContext(null)),
      2025,
      RECORDS,
      0,
      0,
      PROFIT_BEFORE_TAX,
    );

    expect(result.donations.amount).toBe(0);
    expect(result.taxableIncomeAmount).toBeCloseTo(800, 6);
  });

  it("uses the given admin context's category, not the session's", async () => {
    const result = await calculateTaxAmounts(
      mockInjector(adminContext(null)),
      2025,
      RECORDS,
      0,
      0,
      PROFIT_BEFORE_TAX,
      undefined,
      adminContext(DONATIONS),
    );

    expect(result.donations.amount).toBeCloseTo(200, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(800, 6);
  });
});
