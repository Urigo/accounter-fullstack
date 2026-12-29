import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../../admin-context/types.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { ChargePriorPeriodProvider } from '../../../charges/providers/charge-prior-period.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { STANDARD_SORT_CODE_TAX_TREATMENTS } from '../../../sort-codes/helpers/tax-treatment.helper.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import type { DecoratedLedgerRecord } from '../profit-and-loss.helper.js';
import { getProfitLossReportAmounts } from '../profit-and-loss.helper.js';
import { calculateTaxAmounts, calculateYearTax } from '../tax.helper.js';

/*
 * Charges marked as belonging to an earlier tax year: what they book later is taken out of the
 * taxable income of the year they are booked in, whole and once. All values are made up.
 */

const BANK = 'bank';
const FINES = 'fines';
const DONATIONS = 'donations';
const SORT_CODES: Record<string, number> = {
  [BANK]: 100,
  income: 800,
  rnd: 920,
  rent: 940,
  [FINES]: 947,
  [DONATIONS]: 948,
  reserve: 931,
  'capital-gain': 991,
};

const ADMIN_CONTEXT = {
  ownerId: 'owner',
  general: { taxCategories: { fineTaxCategoryId: FINES, donationsTaxCategoryId: DONATIONS } },
  foreignSecurities: { taxCategories: {} },
} as unknown as AdminContext;

function mockInjector(marks: Record<string, number>): Injector {
  const providers = new Map<unknown, unknown>([
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    [AdminContextProvider, { getVerifiedAdminContext: async () => ADMIN_CONTEXT }],
    [
      ChargePriorPeriodProvider,
      {
        getYearsByOwnerIdLoader: {
          load: async (ownerId: string) => new Map(ownerId === 'owner' ? Object.entries(marks) : []),
        },
      },
    ],
    [
      CorporateTaxesProvider,
      {
        getCorporateTaxByCorporateIdAndDate: async () => ({
          tax_rate: '23',
          original_tax_rate: '23',
        }),
      },
    ],
    [
      BusinessTripsProvider,
      {
        getBusinessTripsByDates: async () => [],
        getUndatedBusinessTripsWithLedgerByDates: async () => [],
        getBusinessTripsCrossingDates: async () => [],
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

/** A record of `chargeId` debiting one entity and crediting another, in shekels */
function record(
  chargeId: string,
  debit: string,
  credit: string,
  amount: number,
): DecoratedLedgerRecord {
  return {
    id: `${chargeId}-${debit}-${credit}`,
    charge_id: chargeId,
    debit_entity1: debit,
    credit_entity1: credit,
    debit_local_amount1: String(amount),
    credit_local_amount1: String(amount),
    debit_entity_sort_code1: SORT_CODES[debit],
    credit_entity_sort_code1: SORT_CODES[credit],
  } as unknown as DecoratedLedgerRecord;
}

const ledger = () =>
  new Map<number, DecoratedLedgerRecord[]>([
    [2023, [record('rnd-2023', 'rnd', BANK, 300)]],
    [2024, [record('rnd-2024', 'rnd', BANK, 600), record('late-rent', 'rent', BANK, 5)]],
    [
      2025,
      [
        record('sale', BANK, 'income', 10_000),
        record('rnd-2025', 'rnd', BANK, 900),
        record('rent', 'rent', BANK, 200),
        record('late-rent', 'rent', BANK, 70),
        record('late-sale', BANK, 'income', 400),
        record('late-fine', FINES, BANK, 30),
        record('late-donation', DONATIONS, BANK, 50),
        record('late-reserve', 'reserve', BANK, 20),
        record('late-capital-gain', BANK, 'capital-gain', 80),
      ],
    ],
  ]);

const compute = (marks: Record<string, number> = {}, year = 2025, books = ledger()) =>
  calculateYearTax(mockInjector(marks), year, books, new Map(), ADMIN_CONTEXT);

/** The taxable income of both rates */
const totalIncome = (result: Awaited<ReturnType<typeof compute>>) =>
  result.taxableIncomeAmount + result.specialTaxableIncome.amount;

describe('prior-period adjustments in the tax computation', () => {
  it('adds an expense of an earlier year back, on a line of its own with its records', async () => {
    const before = await compute();
    const after = await compute({ 'late-rent': 2024 });
    expect(after.priorPeriodAdjustments.amount).toBe(70);
    expect(after.priorPeriodAdjustments.records).toMatchObject([
      { sortCode: 940, amount: 70, records: [{ financialEntityId: 'rent', amount: 70 }] },
    ]);
    expect(after.taxableIncomeAmount - before.taxableIncomeAmount).toBeCloseTo(70, 6);
    expect(after.currentTaxExpense - before.currentTaxExpense).toBeCloseTo(70 * 0.23, 6);
  });

  it('takes an income of an earlier year out, as a negative amount', async () => {
    const before = await compute();
    const after = await compute({ 'late-sale': 2023 });
    expect(after.priorPeriodAdjustments.amount).toBe(-400);
    expect(after.taxableIncomeAmount - before.taxableIncomeAmount).toBeCloseTo(-400, 6);
  });

  it('leaves the profit of the books as it is, in what callers share too', async () => {
    const books = ledger();
    const profitLossByYear = new Map<number, ReturnType<typeof getProfitLossReportAmounts>>();
    const { profitAndLoss } = await calculateYearTax(
      mockInjector({ 'late-rent': 2024, 'rnd-2025': 2024 }),
      2025,
      books,
      profitLossByYear,
      ADMIN_CONTEXT,
    );
    expect(profitAndLoss).toEqual(getProfitLossReportAmounts(books.get(2025)!));
    for (const [year, amounts] of profitLossByYear) {
      expect(amounts).toEqual(getProfitLossReportAmounts(books.get(year)!));
    }
  });

  it('counts only what the charge books after the year it belongs to', async () => {
    // booked in 2024 and 2025: the part in 2024 is that year's own
    const inOwnYear = await compute({ 'late-rent': 2024 }, 2024);
    expect(inOwnYear.priorPeriodAdjustments.amount).toBe(0);
    const later = await compute({ 'late-rent': 2025 });
    expect(later.priorPeriodAdjustments.amount).toBe(0);
  });

  // Each of these is adjusted for on a line of its own when it is of the year. Once it is of an
  // earlier year, its whole effect on the taxable income is none, so it must be on one line only
  it.each(['late-fine', 'late-donation', 'late-reserve', 'late-capital-gain', 'late-rent'])(
    'leaves no trace of %s in the taxable income, at either rate',
    async chargeId => {
      const marked = await compute({ [chargeId]: 2024 });
      const books = ledger();
      books.set(
        2025,
        books.get(2025)!.filter(({ charge_id }) => charge_id !== chargeId),
      );
      const withoutIt = await compute({}, 2025, books);
      expect(totalIncome(marked)).toBeCloseTo(totalIncome(withoutIt), 6);
      expect(marked.taxableIncomeAmount).toBeCloseTo(withoutIt.taxableIncomeAmount, 6);
      expect(marked.currentTaxExpense).toBeCloseTo(withoutIt.currentTaxExpense, 6);
      expect(marked.fines.amount).toBe(withoutIt.fines.amount);
      expect(marked.donations.amount).toBe(withoutIt.donations.amount);
      expect(marked.reserves.amount).toBe(withoutIt.reserves.amount);
    },
  );

  it('keeps R&D of an earlier year out of the R&D add-back and the three-year spread', async () => {
    const marked = await compute({ 'rnd-2025': 2024 });
    expect(marked.priorPeriodAdjustments.amount).toBe(900);
    expect(marked.researchAndDevelopmentAddBack).toBeCloseTo(0, 6);
    expect(marked.taxableCumulativeResearchAndDevelopment).toBeCloseTo(-(300 + 600) / 3, 6);
    // the spread of the years after it leaves it out too
    const yearAfter = await compute({ 'rnd-2025': 2024 }, 2026);
    expect(yearAfter.taxableCumulativeResearchAndDevelopment).toBeCloseTo(-600 / 3, 6);
    expect(yearAfter.priorPeriodAdjustments.amount).toBe(0);
  });

  describe('in a year with no marked records', () => {
    it('computes what it did before there were marks', async () => {
      const books = ledger();
      const { profitAndLoss, researchAndDevelopment, ...taxAmounts } = await compute();
      // the amounts by hand: the add-back of R&D is 900, its spread a third of 1,800
      expect(profitAndLoss.profitBeforeTax.amount).toBe(9210);
      expect(researchAndDevelopment.amount).toBe(-900);
      expect(taxAmounts.taxableIncomeAmount).toBeCloseTo(
        9210 + 900 - 600 + 30 + 50 + 20 - 80,
        6,
      );
      expect(taxAmounts.priorPeriodAdjustments).toEqual({ amount: 0, records: [] });

      // and every other output is that of the year's whole ledger
      const { researchAndDevelopmentAddBack, taxableCumulativeResearchAndDevelopment, ...rest } =
        taxAmounts;
      expect(rest).toEqual(
        await calculateTaxAmounts(
          mockInjector({}),
          2025,
          books.get(2025)!,
          researchAndDevelopmentAddBack,
          taxableCumulativeResearchAndDevelopment,
          profitAndLoss.profitBeforeTax.amount,
          undefined,
          ADMIN_CONTEXT,
        ),
      );
    });

    it('is not changed by the marks of charges booked in other years', async () => {
      const none = await compute({}, 2023);
      expect(await compute({ 'late-rent': 2024, 'late-sale': 2022, other: 2001 }, 2023)).toEqual(
        none,
      );
    });
  });
});
