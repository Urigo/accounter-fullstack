import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import {
  STANDARD_SORT_CODE_TAX_TREATMENTS,
  type SortCodeTaxTreatment,
} from '../../../sort-codes/helpers/tax-treatment.helper.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import { DecoratedLedgerRecord, getProfitLossReportAmounts } from '../profit-and-loss.helper.js';
import {
  calculateCumulativeRnDExpenses,
  calculateTaxAmounts,
  calculateYearTax,
  computeCurrentTax,
  computeDeferredTax,
  researchAndDevelopmentForTax,
} from '../tax.helper.js';

const YEAR = 2025;
const BANK_SORT_CODE = 100;

let recordId = 0;
/** A ledger record debiting `debit` and crediting `credit`, each with its sort code */
function entry(
  debit: [entityId: string, sortCode: number],
  credit: [entityId: string, sortCode: number],
  amount: number,
): DecoratedLedgerRecord {
  return {
    id: `record-${++recordId}`,
    debit_entity1: debit[0],
    debit_entity_sort_code1: debit[1],
    debit_local_amount1: String(amount),
    credit_entity1: credit[0],
    credit_entity_sort_code1: credit[1],
    credit_local_amount1: String(amount),
    debit_entity2: null,
    debit_local_amount2: null,
    credit_entity2: null,
    credit_local_amount2: null,
  } as unknown as DecoratedLedgerRecord;
}

const BANK: [string, number] = ['bank', BANK_SORT_CODE];
const revenue = (amount: number) => entry(BANK, ['revenue', 800], amount);
const rnd = (amount: number) => entry(['rnd-salaries', 930], BANK, amount);
const reserve = (amount: number, entityId = 'vacation-reserve') =>
  entry([entityId, 931], BANK, amount);

/** The reserves sort codes of the standard chart */
const STANDARD_RESERVES = new Set([931]);

type SortCodeRow = { key: number; tax_treatment: SortCodeTaxTreatment | null };

/** The owner's sort codes with a tax treatment: those of the standard chart unless given */
const STANDARD_SORT_CODES: SortCodeRow[] = [...STANDARD_SORT_CODE_TAX_TREATMENTS].map(
  ([key, tax_treatment]) => ({ key, tax_treatment }),
);

function fakeInjector(
  taxExcludedCategoryIds: string[] = [],
  sortCodes: SortCodeRow[] = STANDARD_SORT_CODES,
) {
  const providers = new Map<unknown, unknown>([
    [
      SortCodesProvider,
      { getSortCodesByOwnerIdLoader: { load: async () => sortCodes } },
    ],
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: 'owner',
          general: {
            taxCategories: {
              fineTaxCategoryId: 'fines',
              untaxableGiftsTaxCategoryId: 'gifts',
              salaryExcessExpensesTaxCategoryId: 'salary-excess',
            },
          },
          foreignSecurities: { taxCategories: {} },
        }),
      },
    ],
    [
      CorporateTaxesProvider,
      {
        getCorporateTaxesByDateLoader: {
          load: async () => ({ tax_rate: '23', original_tax_rate: '23' }),
        },
      },
    ],
    [BusinessTripsProvider, { getBusinessTripsByDates: async () => [] }],
    [
      TaxCategoriesProvider,
      {
        getAllTaxCategories: async () =>
          taxExcludedCategoryIds.map(id => ({ id, tax_excluded: true })),
      },
    ],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

/** The tax computation of `year`, as the tax report, the tax charge and 6111 run it */
async function taxableIncome(
  ledgerByYear: Map<number, DecoratedLedgerRecord[]>,
  year = YEAR,
  taxExcludedCategoryIds: string[] = [],
  sortCodes?: SortCodeRow[],
) {
  const result = await calculateYearTax(
    fakeInjector(taxExcludedCategoryIds, sortCodes),
    year,
    ledgerByYear,
  );
  return { ...result, profitBeforeTax: result.profitAndLoss.profitBeforeTax.amount };
}

describe('reserves (sort code 931 in the standard chart) in the tax computation', () => {
  it('adds a reserve expense back exactly once, in its year', async () => {
    const ledgerByYear = new Map([[YEAR, [revenue(1000), reserve(300)]]]);

    const { profitBeforeTax, reserves, researchAndDevelopmentExpensesForTax, taxableIncomeAmount } =
      await taxableIncome(ledgerByYear);

    expect(profitBeforeTax).toBe(700);
    expect(reserves.amount).toBe(300);
    expect(researchAndDevelopmentExpensesForTax).toBe(0);
    expect(taxableIncomeAmount).toBe(1000);
  });

  it('keeps a reserve out of the section 20A spread of the following years', async () => {
    const ledgerByYear = new Map([
      [YEAR, [reserve(300)]],
      [YEAR + 1, []],
      [YEAR + 2, []],
    ]);

    for (const year of [YEAR, YEAR + 1, YEAR + 2]) {
      expect(calculateCumulativeRnDExpenses(year, ledgerByYear, STANDARD_RESERVES)).toBe(0);
    }
    expect((await taxableIncome(ledgerByYear, YEAR + 1)).taxableIncomeAmount).toBe(0);
    expect((await taxableIncome(ledgerByYear, YEAR + 2)).taxableIncomeAmount).toBe(0);
  });

  it('spreads only the non-reserve R&D (930) and still presents both in the P&L', async () => {
    const ledgerByYear = new Map([[YEAR, [revenue(1000), rnd(600), reserve(300)]]]);

    const { researchAndDevelopmentExpenses } = getProfitLossReportAmounts(ledgerByYear.get(YEAR)!);
    expect(researchAndDevelopmentExpenses.amount).toBe(-900);
    expect(researchAndDevelopmentForTax(researchAndDevelopmentExpenses, YEAR, STANDARD_RESERVES).amount).toBe(-600);
    expect(calculateCumulativeRnDExpenses(YEAR, ledgerByYear, STANDARD_RESERVES)).toBe(-600);

    const {
      profitBeforeTax,
      reserves,
      researchAndDevelopment,
      researchAndDevelopmentAddBack,
      researchAndDevelopmentExpensesForTax,
      taxableIncomeAmount,
    } = await taxableIncome(ledgerByYear);
    expect(profitBeforeTax).toBe(100);
    expect(researchAndDevelopment.records.map(record => record.sortCode)).toEqual([930]);
    expect(researchAndDevelopmentAddBack).toBe(600);
    expect(reserves.amount).toBe(300);
    expect(researchAndDevelopmentExpensesForTax).toBe(-200);
    // 100 profit + 600 R&D add-back + 300 reserves − 200 (a third of the R&D)
    expect(taxableIncomeAmount).toBe(800);
  });

  it('does not add back a reserve in a tax-excluded category', async () => {
    const ledgerByYear = new Map([[YEAR, [revenue(1000), reserve(300, 'excluded-reserve')]]]);

    const { reserves, researchAndDevelopmentExpensesForTax, taxableIncomeAmount } =
      await taxableIncome(ledgerByYear, YEAR, ['excluded-reserve']);

    expect(reserves.amount).toBe(0);
    expect(researchAndDevelopmentExpensesForTax).toBe(0);
    expect(taxableIncomeAmount).toBe(700);
  });

  it('keeps reserves of years before the 2025 cutover in R&D, as filed', async () => {
    const ledgerByYear = new Map([
      [2023, [reserve(300)]],
      [2024, [reserve(600)]],
      [2025, [revenue(1000), reserve(900)]],
    ]);

    const rnd2024 = getProfitLossReportAmounts(ledgerByYear.get(2024)!).researchAndDevelopmentExpenses;
    expect(researchAndDevelopmentForTax(rnd2024, 2024, STANDARD_RESERVES).amount).toBe(-600);
    // 2023 and 2024 still spread into 2025; 2025's own reserve does not
    expect(calculateCumulativeRnDExpenses(2025, ledgerByYear, STANDARD_RESERVES)).toBe(-900);

    const { researchAndDevelopmentAddBack, reserves, taxableIncomeAmount } =
      await taxableIncome(ledgerByYear, 2025);
    expect(researchAndDevelopmentAddBack).toBeCloseTo(0);
    expect(reserves.amount).toBe(900);
    // 100 profit + 900 reserves − 300 (a third of the 2023 and 2024 reserves)
    expect(taxableIncomeAmount).toBe(700);
  });
});

describe('the tax treatments come from the owner\'s sort codes', () => {
  it('treats a configured reserves code other than 931 as reserves, and 931 as ordinary R&D', async () => {
    // the owner books reserves under 930, and ordinary R&D salaries under 931
    const sortCodes: SortCodeRow[] = [{ key: 930, tax_treatment: 'RESERVES' }];
    const ledgerByYear = new Map([
      [YEAR, [revenue(1000), entry(['reserve', 930], BANK, 300), entry(['salaries', 931], BANK, 600)]],
    ]);

    const {
      profitBeforeTax,
      reserves,
      researchAndDevelopment,
      researchAndDevelopmentAddBack,
      researchAndDevelopmentExpensesForTax,
      taxableIncomeAmount,
    } = await taxableIncome(ledgerByYear, YEAR, [], sortCodes);

    expect(profitBeforeTax).toBe(100);
    expect(reserves.amount).toBe(300);
    expect(researchAndDevelopment.records.map(record => record.sortCode)).toEqual([931]);
    expect(researchAndDevelopmentAddBack).toBe(600);
    expect(researchAndDevelopmentExpensesForTax).toBe(-200);
    // 100 profit + 600 R&D add-back + 300 reserves − 200 (a third of the 931 R&D)
    expect(taxableIncomeAmount).toBe(800);
    expect(calculateCumulativeRnDExpenses(YEAR, ledgerByYear, new Set([930]))).toBe(-600);
  });

  it('applies no reserves treatment when no sort code has it', async () => {
    const ledgerByYear = new Map([[YEAR, [revenue(1000), rnd(600), reserve(300)]]]);

    const {
      reserves,
      researchAndDevelopment,
      researchAndDevelopmentAddBack,
      researchAndDevelopmentExpensesForTax,
      taxableIncomeAmount,
    } = await taxableIncome(ledgerByYear, YEAR, [], []);

    // 931 is ordinary R&D: no add-back as reserves, and spread over three years with the rest
    expect(reserves.amount).toBe(0);
    expect(researchAndDevelopment.records.map(record => record.sortCode).toSorted()).toEqual([
      930, 931,
    ]);
    expect(researchAndDevelopmentAddBack).toBe(900);
    expect(researchAndDevelopmentExpensesForTax).toBe(-300);
    // 100 profit + 900 R&D add-back − 300 (a third of the R&D)
    expect(taxableIncomeAmount).toBe(700);
  });

  it('applies the other treatments to the sort codes that have them, not to their standard keys', async () => {
    const sortCodes: SortCodeRow[] = [
      { key: 980, tax_treatment: 'NONTAXABLE_LINKAGE' },
      { key: 981, tax_treatment: 'REGULAR_RATE_INCOME' },
      { key: 949, tax_treatment: 'BUSINESS_TRIPS' },
      { key: 926, tax_treatment: 'NON_DEDUCTIBLE_RND' },
    ];
    const excluded = ['excluded-linkage', 'excluded-trips', 'excluded-rnd'];
    const records = [
      // on the configured codes
      entry(['excluded-linkage', 980], BANK, 10),
      entry(BANK, ['special-income', 981], 20),
      entry(['excluded-trips', 949], BANK, 30),
      entry(['excluded-rnd', 926], BANK, 40),
      // on the standard keys, which have no treatment here
      entry(['excluded-linkage', 990], BANK, 100),
      entry(BANK, ['special-income', 991], 200),
      entry(['excluded-trips', 945], BANK, 300),
      entry(['excluded-rnd', 922], BANK, 400),
    ];

    const injector = fakeInjector(excluded, sortCodes);
    const result = await calculateTaxAmounts(injector, YEAR, records, 0, 0, 0);
    const standard = await calculateTaxAmounts(fakeInjector(excluded), YEAR, records, 0, 0, 0);

    expect(result.nontaxableLinkage.amount).toBe(10);
    expect(result.specialTaxableIncome.amount).toBe(20);
    expect(result.businessTripsExcessExpensesAmount).toBe(30);
    expect(result.researchAndDevelopmentExpensesForTax).toBe(40);

    expect(standard.nontaxableLinkage.amount).toBe(100);
    expect(standard.specialTaxableIncome.amount).toBe(200);
    expect(standard.businessTripsExcessExpensesAmount).toBe(300);
    expect(standard.researchAndDevelopmentExpensesForTax).toBe(400);
  });
});

const rates = { taxRate: 0.12, specialTaxRate: 0.23 };

describe('computeCurrentTax', () => {
  it('books no tax in a loss year and reports the taxable loss', () => {
    const result = computeCurrentTax({
      ...rates,
      taxableIncomeAmount: -1_000_000,
      specialTaxableIncomeAmount: 0,
    });
    expect(result.annualTaxExpenseAmount).toBeCloseTo(-120_000);
    expect(result.currentTaxExpense).toBe(0);
    expect(result.taxableLoss).toBe(1_000_000);
    expect(result.mixedRateLoss).toBe(false);
  });

  it('books no tax and no loss when taxable income is exactly zero', () => {
    const result = computeCurrentTax({
      ...rates,
      taxableIncomeAmount: 0,
      specialTaxableIncomeAmount: 0,
    });
    expect(result.currentTaxExpense).toBe(0);
    expect(result.taxableLoss).toBe(0);
    expect(result.mixedRateLoss).toBe(false);
  });

  it('keeps profit-year amounts unchanged', () => {
    const result = computeCurrentTax({
      ...rates,
      taxableIncomeAmount: 1_000_000,
      specialTaxableIncomeAmount: 100_000,
    });
    expect(result.annualTaxExpenseAmount).toBeCloseTo(143_000);
    expect(result.currentTaxExpense).toBeCloseTo(143_000);
    expect(result.taxableLoss).toBe(0);
    expect(result.mixedRateLoss).toBe(false);
  });

  it('flags a preferred-rate loss with a sort-991 profit', () => {
    const result = computeCurrentTax({
      ...rates,
      taxableIncomeAmount: -500_000,
      specialTaxableIncomeAmount: 100_000,
    });
    expect(result.mixedRateLoss).toBe(true);
    expect(result.currentTaxExpense).toBe(0);
    expect(result.taxableLoss).toBe(400_000);
  });

  it('flags a preferred-rate profit with a sort-991 loss', () => {
    const result = computeCurrentTax({
      ...rates,
      taxableIncomeAmount: 500_000,
      specialTaxableIncomeAmount: -100_000,
    });
    expect(result.mixedRateLoss).toBe(true);
    expect(result.currentTaxExpense).toBeCloseTo(37_000);
    expect(result.taxableLoss).toBe(0);
  });
});

describe('computeDeferredTax', () => {
  it('creates a deferred tax asset of the negative tax of a loss year', () => {
    expect(
      computeDeferredTax({ annualTaxExpenseAmount: -120_000, openingDeferredTaxAsset: 30_000 }),
    ).toEqual({
      currentTaxExpense: 0,
      deferredTaxAssetCreated: 120_000,
      deferredTaxAssetUtilized: 0,
    });
  });

  it('uses the whole carried asset when the tax of the year covers it', () => {
    expect(
      computeDeferredTax({ annualTaxExpenseAmount: 143_000, openingDeferredTaxAsset: 120_000 }),
    ).toEqual({
      currentTaxExpense: 23_000,
      deferredTaxAssetCreated: 0,
      deferredTaxAssetUtilized: 120_000,
    });
  });

  it('uses the carried asset only up to the tax of the year', () => {
    expect(
      computeDeferredTax({ annualTaxExpenseAmount: 50_000, openingDeferredTaxAsset: 120_000 }),
    ).toEqual({
      currentTaxExpense: 0,
      deferredTaxAssetCreated: 0,
      deferredTaxAssetUtilized: 50_000,
    });
  });

  it('books the whole tax as current tax with no carried asset', () => {
    expect(
      computeDeferredTax({ annualTaxExpenseAmount: 143_000, openingDeferredTaxAsset: 0 }),
    ).toEqual({
      currentTaxExpense: 143_000,
      deferredTaxAssetCreated: 0,
      deferredTaxAssetUtilized: 0,
    });
  });

  it('ignores a credit balance on the asset', () => {
    expect(
      computeDeferredTax({ annualTaxExpenseAmount: 10_000, openingDeferredTaxAsset: -5_000 }),
    ).toEqual({
      currentTaxExpense: 10_000,
      deferredTaxAssetCreated: 0,
      deferredTaxAssetUtilized: 0,
    });
  });

  it('books nothing when the tax is exactly zero', () => {
    expect(
      computeDeferredTax({ annualTaxExpenseAmount: 0, openingDeferredTaxAsset: 120_000 }),
    ).toEqual({
      currentTaxExpense: 0,
      deferredTaxAssetCreated: 0,
      deferredTaxAssetUtilized: 0,
    });
  });
});

describe('the reported business in the tax computation', () => {
  it("reads the reported business's sort codes, not the logged-in one's", async () => {
    const base = fakeInjector();
    const loadedOwners: string[] = [];
    const injector = {
      get: (token: unknown) =>
        token === SortCodesProvider
          ? {
              getSortCodesByOwnerIdLoader: {
                load: async (ownerId: string) => {
                  loadedOwners.push(ownerId);
                  return STANDARD_SORT_CODES;
                },
              },
            }
          : base.get(token as never),
    } as unknown as Injector;
    const adminContext = {
      ...(await base.get(AdminContextProvider).getVerifiedAdminContext()),
      ownerId: 'reported',
    };

    await calculateYearTax(
      injector,
      YEAR,
      new Map([[YEAR, [revenue(1000)]]]),
      undefined,
      adminContext,
    );

    expect(new Set(loadedOwners)).toEqual(new Set(['reported']));
  });
});
