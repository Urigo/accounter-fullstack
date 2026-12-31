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
 * Donations are not a deductible expense: the donations category of the admin context is added back
 * to taxable income once, as 6111 line 183 does, and earns the section 46 credit against the tax.
 * All values are made up.
 */

const DONATIONS = 'tax-category-donations';
const INCOME = 'tax-category-income';
const BANK = 'bank-account';

function adminContext(donationsTaxCategoryId: string | null): AdminContext {
  return {
    ownerId: 'owner',
    general: { taxCategories: { donationsTaxCategoryId } },
    authorities: { taxBusinessId: 'tax-authority' },
    foreignSecurities: { taxCategories: {} },
  } as unknown as AdminContext;
}

function mockInjector(sessionContext: AdminContext, taxRate = '23'): Injector {
  const providers = new Map<unknown, unknown>([
    // no classification was ever changed from a tax year on
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    [AdminContextProvider, { getVerifiedAdminContext: async () => sessionContext }],
    [
      CorporateTaxesProvider,
      {
        getCorporateTaxByCorporateIdAndDate: async () => ({ tax_rate: taxRate, original_tax_rate: '23' }),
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
  const compute = (session: AdminContext, records = RECORDS, given?: AdminContext) =>
    calculateTaxAmounts(
      mockInjector(session),
      2025,
      records,
      0,
      0,
      PROFIT_BEFORE_TAX,
      undefined,
      given,
    );

  it('adds donations back to taxable income once', async () => {
    const result = await compute(adminContext(DONATIONS));
    expect(result.donations.amount).toBeCloseTo(200, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
    // 23% of 1,000: donations of 200 are not over the year's minimum, so they earn no credit
    expect(result.currentTaxExpense).toBeCloseTo(230, 6);
  });

  /** Donations out of a profit of `profit` before them */
  const year = (
    profit: number,
    donations: number,
    { taxRate, taxYear = 2025 }: { taxRate?: string; taxYear?: number } = {},
  ) =>
    calculateTaxAmounts(
      mockInjector(adminContext(DONATIONS), taxRate),
      taxYear,
      [
        record(BANK, INCOME, profit),
        ...(donations ? [record(DONATIONS, BANK, donations)] : []),
      ],
      0,
      0,
      profit - donations,
    );

  it('leaves the tax as if the donations were deducted, under the ceiling', async () => {
    const result = await year(100_000, 10_000);
    expect(result.taxableIncomeAmount).toBeCloseTo(100_000, 6);
    expect(result.donationsTaxCredit).toEqual({
      credit: 2300,
      uncreditedDonations: 0,
      amountsMissing: false,
      warnings: [],
    });
    // 23% of the 90,000 left after the donations
    expect(result.currentTaxExpense).toBeCloseTo(20_700, 6);
  });

  it('credits no more than 30% of the taxable income', async () => {
    const result = await year(100_000, 40_000);
    expect(result.donationsTaxCredit).toMatchObject({ credit: 6900, uncreditedDonations: 10_000 });
    expect(result.currentTaxExpense).toBeCloseTo(23_000 - 6900, 6);
  });

  it('gives no credit in a loss year', async () => {
    const result = await year(-50_000, 10_000);
    expect(result.taxableIncomeAmount).toBeCloseTo(-50_000, 6);
    expect(result.currentTaxExpense).toBe(0);
    expect(result.donationsTaxCredit).toMatchObject({ credit: 0, uncreditedDonations: 10_000 });
  });

  it('gives no credit and warns in a year with no yearly amounts', async () => {
    const result = await year(100_000, 10_000, { taxYear: 2010 });
    expect(result.currentTaxExpense).toBeCloseTo(23_000, 6);
    expect(result.donationsTaxCredit).toMatchObject({ credit: 0, amountsMissing: true });
    expect(result.donationsTaxCredit.warnings).toHaveLength(1);
  });

  it('changes nothing in a year without donations', async () => {
    const result = await year(100_000, 0, { taxYear: 2010 });
    expect(result.currentTaxExpense).toBeCloseTo(23_000, 6);
    expect(result.donationsTaxCredit).toEqual({
      credit: 0,
      uncreditedDonations: 0,
      amountsMissing: false,
      warnings: [],
    });
  });

  it('credits at the regular rate when the income is taxed at a preferred one', async () => {
    const result = await year(100_000, 10_000, { taxRate: '12' });
    expect(result.donationsTaxCredit.credit).toBe(2300);
    expect(result.currentTaxExpense).toBeCloseTo(12_000 - 2300, 6);
  });

  it('collects nothing when no donations category is set', async () => {
    const result = await compute(adminContext(null));
    expect(result.donations.amount).toBe(0);
    expect(result.taxableIncomeAmount).toBeCloseTo(800, 6);
    expect(result.currentTaxExpense).toBeCloseTo(184, 6);
  });

  it("uses the given admin context's category, not the session's", async () => {
    const result = await compute(adminContext(null), RECORDS, adminContext(DONATIONS));
    expect(result.donations.amount).toBeCloseTo(200, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
  });

  it.each(['fineTaxCategoryId', 'untaxableGiftsTaxCategoryId', 'salaryExcessExpensesTaxCategoryId'])(
    'counts a category that is also %s once',
    async role => {
      const context = adminContext(DONATIONS);
      Object.assign(context.general.taxCategories, { [role]: DONATIONS });
      const result = await compute(context);
      expect(result.donations.amount).toBe(0);
      expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
    },
  );

  it('counts donations on a reserves sort code once, as donations', async () => {
    const onReserves = { ...record(DONATIONS, BANK, 200), debit_entity_sort_code1: 931 };
    const result = await compute(adminContext(DONATIONS), [RECORDS[0]!, onReserves]);
    expect(result.reserves.amount).toBe(0);
    expect(result.donations.amount).toBeCloseTo(200, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
  });

  it('moves no income between the two rates for donations on a regular-rate sort code', async () => {
    // 100,000 at the preferred rate, 50,000 at the regular one, and a donation booked on 991
    const at991 = { ...record(BANK, 'regular-income', 50_000), credit_entity_sort_code1: 991 };
    const donation = { ...record(DONATIONS, BANK, 10_000), debit_entity_sort_code1: 991 };
    const result = await calculateTaxAmounts(
      mockInjector(adminContext(DONATIONS), '7.5'),
      2025,
      [record(BANK, INCOME, 100_000), at991, donation],
      0,
      0,
      140_000,
    );
    expect(result.taxableIncomeAmount).toBeCloseTo(100_000, 6);
    expect(result.specialTaxableIncome.amount).toBeCloseTo(50_000, 6);
    expect(result.currentTaxExpense).toBeCloseTo(7500 + 11_500 - 2300, 6);
  });
});
