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
import { buildTaxAdjustmentEntries } from '../shaam6111-computation.helper.js';
import {
  calculateCumulativeRnDExpenses,
  calculateTaxAmounts,
  calculateYearTax,
  computeCurrentTax,
  computeDeferredTax,
  researchAndDevelopmentForTax,
} from '../tax.helper.js';
import {
  ClassificationTimeline,
  EMPTY_CLASSIFICATION_TIMELINE,
} from '../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';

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

type SortCodeRow = {
  key: number;
  tax_treatment: SortCodeTaxTreatment | null;
  /** only read with a classification history, which is kept per owner */
  owner_id?: string;
  default_irs_code?: number | null;
};

/** The owner's sort codes with a tax treatment: those of the standard chart unless given */
const STANDARD_SORT_CODES: SortCodeRow[] = [...STANDARD_SORT_CODE_TAX_TREATMENTS].map(
  ([key, tax_treatment]) => ({ key, tax_treatment }),
);

const adminContext = (ownerId: string) => ({
  ownerId,
  general: {
    taxCategories: {
      fineTaxCategoryId: 'fines',
      untaxableGiftsTaxCategoryId: 'gifts',
      salaryExcessExpensesTaxCategoryId: 'salary-excess',
    },
  },
  foreignSecurities: { taxCategories: {} },
});

function fakeInjector(
  taxExcludedCategoryIds: string[] = [],
  sortCodes: SortCodeRow[] = STANDARD_SORT_CODES,
  /** no classification was ever changed from a tax year on, unless given */
  timeline: ClassificationTimeline = EMPTY_CLASSIFICATION_TIMELINE,
) {
  const providers = new Map<unknown, unknown>([
    [ClassificationHistoryProvider, { getTimeline: async () => timeline }],
    [
      SortCodesProvider,
      { getSortCodesByOwnerIdLoader: { load: async () => sortCodes } },
    ],
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => adminContext('owner'),
        adminContextByOwnerIdLoader: { load: async (ownerId: string) => adminContext(ownerId) },
      },
    ],
    [
      CorporateTaxesProvider,
      {
        getCorporateTaxByCorporateIdAndDate: async () => ({ tax_rate: '23', original_tax_rate: '23' }),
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
  timeline?: ClassificationTimeline,
) {
  const result = await calculateYearTax(
    fakeInjector(taxExcludedCategoryIds, sortCodes, timeline),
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

  it('adds salary excess expenses on a reserves sort code back once, not as a reserve too', async () => {
    const ledgerByYear = new Map([
      [YEAR, [revenue(1000), reserve(300), reserve(200, 'salary-excess')]],
    ]);

    const { profitBeforeTax, reserves, salaryExcessExpensesAmount, taxableIncomeAmount } =
      await taxableIncome(ledgerByYear);

    expect(profitBeforeTax).toBe(500);
    expect(reserves.amount).toBe(300);
    expect(
      reserves.records.flatMap(record => record.records.map(sub => sub.financialEntityId)),
    ).toEqual(['vacation-reserve']);
    expect(salaryExcessExpensesAmount).toBe(200);
    // 500 profit + 300 reserves + 200 salary excess expenses
    expect(taxableIncomeAmount).toBe(1000);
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

describe('depreciation of R&D assets (the RND_DEPRECIATION tax treatment)', () => {
  const RND_DEPRECIATION_SORT_CODE = 923;
  const CUTOVER = 2025;
  const rndDepreciation = (amount: number) =>
    entry(['rnd-depreciation', RND_DEPRECIATION_SORT_CODE], ['accumulated-depreciation', 210], amount);

  /** The standard chart: no sort code has the treatment */
  const neverSet = STANDARD_SORT_CODES;
  /** The owner set the treatment on its R&D depreciation sort code, from the tax year CUTOVER on */
  const setFromCutover: SortCodeRow[] = [
    ...STANDARD_SORT_CODES,
    {
      key: RND_DEPRECIATION_SORT_CODE,
      tax_treatment: 'RND_DEPRECIATION',
      owner_id: 'owner',
      default_irs_code: null,
    },
  ];
  const untilBeforeCutover = new ClassificationTimeline(
    [],
    [
      {
        owner_id: 'owner',
        sort_code_key: RND_DEPRECIATION_SORT_CODE,
        field: 'TAX_TREATMENT',
        until_year: CUTOVER - 1,
        tax_treatment: null,
        int_value: null,
      },
    ],
  );

  const withTreatment = (ledgerByYear: Map<number, DecoratedLedgerRecord[]>, year: number) =>
    taxableIncome(ledgerByYear, year, [], setFromCutover, untilBeforeCutover);
  const withoutTreatment = (ledgerByYear: Map<number, DecoratedLedgerRecord[]>, year: number) =>
    taxableIncome(ledgerByYear, year, [], neverSet);

  /** R&D and R&D depreciation in every year, growing, so no two years can be mistaken */
  const everyYear = new Map([
    [2023, [rnd(300), rndDepreciation(30)]],
    [2024, [rnd(600), rndDepreciation(60)]],
    [2025, [revenue(10_000), rnd(900), rndDepreciation(90)]],
    [2026, [revenue(10_000), rnd(1200), rndDepreciation(120)]],
  ]);

  /** Depreciation in the cutover year only, to see what the following years lose */
  const cutoverYearOnly = new Map<number, DecoratedLedgerRecord[]>([
    [2023, [rnd(300)]],
    [2024, [rnd(600)]],
    [2025, [revenue(10_000), rnd(900), rndDepreciation(90)]],
    [2026, [revenue(10_000), rnd(1200)]],
    [2027, [revenue(10_000), rnd(1500)]],
    [2028, [revenue(10_000), rnd(1800)]],
  ]);

  it('changes nothing for a business that never sets it: depreciation stays in R&D for tax', async () => {
    const {
      profitBeforeTax,
      researchAndDevelopment,
      researchAndDevelopmentAddBack,
      researchAndDevelopmentExpensesForTax,
      taxableIncomeAmount,
    } = await withoutTreatment(everyYear, 2025);

    expect(profitBeforeTax).toBe(9010);
    expect(researchAndDevelopment.records.map(record => record.sortCode).toSorted()).toEqual([
      RND_DEPRECIATION_SORT_CODE,
      930,
    ]);
    // the whole R&D line of the P&L, depreciation included
    expect(researchAndDevelopmentAddBack).toBe(990);
    // a third of 330 (2023), 660 (2024) and 990 (2025)
    expect(researchAndDevelopmentExpensesForTax).toBe(-660);
    expect(taxableIncomeAmount).toBe(9340);

    // an empty set is the same as none: the R&D of the P&L itself, not a copy
    const rndOfYear = getProfitLossReportAmounts(everyYear.get(2025)!).researchAndDevelopmentExpenses;
    expect(researchAndDevelopmentForTax(rndOfYear, 2025, new Set(), new Set())).toBe(rndOfYear);
    expect(calculateCumulativeRnDExpenses(2025, everyYear, STANDARD_RESERVES)).toBe(-1980);
  });

  it('leaves a year before the cutover exactly as it was', async () => {
    const before = await withoutTreatment(everyYear, 2024);
    const after = await withTreatment(everyYear, 2024);

    expect(after.researchAndDevelopmentAddBack).toBe(660);
    // a third of 330 (2023) and 660 (2024)
    expect(after.researchAndDevelopmentExpensesForTax).toBe(-330);
    expect(after.taxableIncomeAmount).toBe(-330);
    expect(after.researchAndDevelopmentAddBack).toBe(before.researchAndDevelopmentAddBack);
    expect(after.researchAndDevelopmentExpensesForTax).toBe(
      before.researchAndDevelopmentExpensesForTax,
    );
    expect(after.taxableIncomeAmount).toBe(before.taxableIncomeAmount);
    expect(after.researchAndDevelopment.records.map(record => record.sortCode).toSorted()).toEqual([
      RND_DEPRECIATION_SORT_CODE,
      930,
    ]);
  });

  it('deducts the depreciation of the cutover year in full, and keeps the earlier years in the spread', async () => {
    const {
      profitBeforeTax,
      profitAndLoss,
      researchAndDevelopment,
      researchAndDevelopmentAddBack,
      researchAndDevelopmentExpensesForTax,
      taxableIncomeAmount,
    } = await withTreatment(everyYear, 2025);

    // the P&L still presents the depreciation as R&D
    expect(profitBeforeTax).toBe(9010);
    expect(profitAndLoss.researchAndDevelopmentExpenses.amount).toBe(-990);
    // R&D for tax is without it
    expect(researchAndDevelopment.records.map(record => record.sortCode)).toEqual([930]);
    expect(researchAndDevelopmentAddBack).toBe(900);
    // a third of 330 (2023, with its 30 of depreciation), 660 (2024, with its 60) and 900 (2025)
    expect(researchAndDevelopmentExpensesForTax).toBe(-630);
    // 90 less added back, 30 less deducted: 60 below the 9340 of a business without the treatment
    expect(taxableIncomeAmount).toBe(9280);
  });

  it('moves 6111 lines 190, 200, 370, 400 and 500 in the cutover year, and not 120, 130 or 150', async () => {
    const lines = async (result: Awaited<ReturnType<typeof taxableIncome>>) => {
      const entries = buildTaxAdjustmentEntries({
        profitBeforeTax: result.profitBeforeTax,
        researchAndDevelopmentAddBack: result.researchAndDevelopmentAddBack,
        researchAndDevelopmentForTax: result.researchAndDevelopmentExpensesForTax,
        fines: 0,
        untaxableGifts: 0,
        businessTripsExcessExpenses: 0,
        salaryExcessExpenses: 0,
        reserves: result.reserves.amount,
        nontaxableLinkage: 0,
        taxableIncome: result.taxableIncomeAmount,
        hasPreferredTaxRate: false,
        // the depreciation report's total, which this treatment does not touch
        depreciation: 140,
      });
      return Object.fromEntries(
        [100, 120, 130, 150, 190, 200, 370, 400, 500].map(code => [
          code,
          entries.find(e => e.code === code)?.amount,
        ]),
      );
    };
    const ledgerByYear = new Map(everyYear);
    ledgerByYear.set(2025, [...everyYear.get(2025)!, reserve(50)]);

    const before = await lines(await withoutTreatment(ledgerByYear, 2025));
    const after = await lines(await withTreatment(ledgerByYear, 2025));

    expect(before).toEqual({
      100: 8960,
      120: 140,
      130: 140,
      150: 50,
      190: 990,
      200: 660,
      370: 380,
      400: 9340,
      500: 9340,
    });
    expect(after).toEqual({
      100: 8960,
      120: 140,
      130: 140,
      150: 50,
      190: 900,
      200: 630,
      370: 320,
      400: 9280,
      500: 9280,
    });
  });

  it('costs each of the two following years only the third they would have deducted', async () => {
    for (const year of [2026, 2027]) {
      const before = await withoutTreatment(cutoverYearOnly, year);
      const after = await withTreatment(cutoverYearOnly, year);

      // no depreciation of their own, so the add-back is the same
      expect(after.researchAndDevelopmentAddBack).toBe(before.researchAndDevelopmentAddBack);
      // a third of the 90 that the cutover year already deducted in full
      expect(
        after.researchAndDevelopmentExpensesForTax - before.researchAndDevelopmentExpensesForTax,
      ).toBeCloseTo(30);
      expect(after.taxableIncomeAmount - before.taxableIncomeAmount).toBeCloseTo(30);
    }

    // over the three years the same 90 is deducted either way: 60 earlier, then 30 and 30 later
    const cutover = [
      await withoutTreatment(cutoverYearOnly, 2025),
      await withTreatment(cutoverYearOnly, 2025),
    ];
    expect(cutover[1].taxableIncomeAmount - cutover[0].taxableIncomeAmount).toBeCloseTo(-60);

    // the year after them is back to the same figures
    const before = await withoutTreatment(cutoverYearOnly, 2028);
    const after = await withTreatment(cutoverYearOnly, 2028);
    expect(after.researchAndDevelopmentExpensesForTax).toBe(
      before.researchAndDevelopmentExpensesForTax,
    );
    expect(after.taxableIncomeAmount).toBe(before.taxableIncomeAmount);
  });

  it('deducts each later year in full as well, with only pre-cutover depreciation left in the spread', async () => {
    const { researchAndDevelopmentAddBack, researchAndDevelopmentExpensesForTax, taxableIncomeAmount } =
      await withTreatment(everyYear, 2026);

    expect(researchAndDevelopmentAddBack).toBe(1200);
    // a third of 660 (2024, with its 60 of depreciation), 900 (2025) and 1200 (2026)
    expect(researchAndDevelopmentExpensesForTax).toBe(-920);
    // 8680 profit + 1200 − 920
    expect(taxableIncomeAmount).toBe(8960);
  });

  it('applies to every year when it is set with no starting year', async () => {
    // a correction of every year: no history row, so 2023 and 2024 leave the spread too
    const { researchAndDevelopmentAddBack, researchAndDevelopmentExpensesForTax } =
      await taxableIncome(everyYear, 2025, [], setFromCutover);

    expect(researchAndDevelopmentAddBack).toBe(900);
    expect(researchAndDevelopmentExpensesForTax).toBe(-600);
  });

  it('leaves reserves on another sort code as they are', async () => {
    const ledgerByYear = new Map([[2025, [revenue(1000), rnd(600), reserve(300), rndDepreciation(90)]]]);

    const { reserves, researchAndDevelopmentAddBack, researchAndDevelopmentExpensesForTax, taxableIncomeAmount } =
      await withTreatment(ledgerByYear, 2025);

    expect(reserves.amount).toBe(300);
    expect(researchAndDevelopmentAddBack).toBe(600);
    expect(researchAndDevelopmentExpensesForTax).toBe(-200);
    // 10 profit + 600 R&D add-back + 300 reserves − 200 (a third of the R&D)
    expect(taxableIncomeAmount).toBe(710);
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
    expect(result.currentTaxExpense).toBe(0);
    expect(result.taxableLoss).toBe(1_000_000);
    expect(result.taxableIncomeLoss).toBe(1_000_000);
    expect(result.specialTaxableIncomeLoss).toBe(0);
    expect(result.mixedRateLoss).toBe(false);
    expect(result.taxBaskets).toEqual([
      expect.objectContaining({ basket: 'PREFERRED_RATE', tax: 0, loss: 1_000_000 }),
      expect.objectContaining({ basket: 'REGULAR_RATE', tax: 0, loss: 0, lossTax: 0 }),
    ]);
    expect(result.taxBaskets[0]!.lossTax).toBeCloseTo(120_000);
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
    expect(result.currentTaxExpense).toBeCloseTo(143_000);
    expect(result.taxableLoss).toBe(0);
    expect(result.mixedRateLoss).toBe(false);
  });

  // The accountant's two cases: a loss is not offset against income taxed at the other rate
  it('taxes a regular-rate profit in full next to a preferred-rate loss', () => {
    const result = computeCurrentTax({
      taxRate: 0.075,
      specialTaxRate: 0.23,
      taxableIncomeAmount: -100_000,
      specialTaxableIncomeAmount: 300_000,
    });
    expect(result.currentTaxExpense).toBeCloseTo(69_000);
    expect(result.taxableIncomeLoss).toBe(100_000);
    expect(result.specialTaxableIncomeLoss).toBe(0);
    expect(result.taxableLoss).toBe(100_000);
    expect(result.mixedRateLoss).toBe(true);
    expect(result.taxBaskets[0]!.lossTax).toBeCloseTo(7500);
  });

  it('taxes a preferred-rate profit in full next to a regular-rate loss', () => {
    const result = computeCurrentTax({
      taxRate: 0.075,
      specialTaxRate: 0.23,
      taxableIncomeAmount: 300_000,
      specialTaxableIncomeAmount: -100_000,
    });
    expect(result.currentTaxExpense).toBeCloseTo(22_500);
    expect(result.taxableIncomeLoss).toBe(0);
    expect(result.specialTaxableIncomeLoss).toBe(100_000);
    expect(result.taxableLoss).toBe(100_000);
    expect(result.mixedRateLoss).toBe(true);
    expect(result.taxBaskets[1]!.lossTax).toBeCloseTo(23_000);
  });

  it('keeps the loss of each basket apart when both are in a loss', () => {
    const result = computeCurrentTax({
      ...rates,
      taxableIncomeAmount: -500_000,
      specialTaxableIncomeAmount: -100_000,
    });
    expect(result.currentTaxExpense).toBe(0);
    expect(result.taxableIncomeLoss).toBe(500_000);
    expect(result.specialTaxableIncomeLoss).toBe(100_000);
    expect(result.taxableLoss).toBe(600_000);
    expect(result.mixedRateLoss).toBe(false);
  });

  it('nets the two incomes when they are taxed at one rate', () => {
    const oneRate = { taxRate: 0.23, specialTaxRate: 0.23 };
    const profit = computeCurrentTax({
      ...oneRate,
      taxableIncomeAmount: -100_000,
      specialTaxableIncomeAmount: 300_000,
    });
    expect(profit.currentTaxExpense).toBeCloseTo(46_000);
    expect(profit.taxableLoss).toBe(0);
    expect(profit.mixedRateLoss).toBe(false);
    expect(profit.taxBaskets).toEqual([expect.objectContaining({ basket: 'ALL', loss: 0 })]);

    const loss = computeCurrentTax({
      ...oneRate,
      taxableIncomeAmount: -300_000,
      specialTaxableIncomeAmount: 100_000,
    });
    expect(loss.currentTaxExpense).toBe(0);
    expect(loss.taxableLoss).toBe(200_000);
    expect(loss.taxableIncomeLoss).toBe(200_000);
    expect(loss.specialTaxableIncomeLoss).toBe(0);
    expect(loss.taxBaskets[0]!.lossTax).toBeCloseTo(46_000);
  });
});

describe('computeCurrentTax with a securities capital result', () => {
  const twoRates = { taxRate: 0.075, specialTaxRate: 0.23 };

  it('offsets a capital loss against securities income only, and carries the rest', () => {
    // regular-rate income: 400 deposit interest, 150 dividends, and a 2,900 capital loss
    const result = computeCurrentTax({
      ...twoRates,
      taxableIncomeAmount: -1800,
      specialTaxableIncomeAmount: 400 + 150 - 2900,
      capitalResultAmount: -2900,
      capitalLossOffsetRoom: 150,
    });

    expect(result.capitalLossOffset).toBe(150);
    expect(result.capitalLoss).toBe(2750);
    // the deposit interest stays taxable
    expect(result.currentTaxExpense).toBeCloseTo(400 * 0.23);
    expect(result.taxableIncomeLoss).toBe(1800);
    expect(result.specialTaxableIncomeLoss).toBe(0);
    expect(result.taxableLoss).toBe(1800 + 2750);
    expect(result.taxBaskets.map(({ basket, income }) => [basket, income])).toEqual([
      ['PREFERRED_RATE', -1800],
      ['REGULAR_RATE', 400],
      ['CAPITAL', -2750],
    ]);
    // the capital loss will save tax at the regular rate
    expect(result.taxBaskets[2]!.lossTax).toBeCloseTo(2750 * 0.23);
  });

  it('never offsets a capital loss against business income, at one rate either', () => {
    const result = computeCurrentTax({
      taxRate: 0.23,
      specialTaxRate: 0.23,
      taxableIncomeAmount: 1000,
      specialTaxableIncomeAmount: -300,
      capitalResultAmount: -300,
    });

    expect(result.currentTaxExpense).toBeCloseTo(230);
    expect(result.capitalLossOffset).toBe(0);
    expect(result.capitalLoss).toBe(300);
    expect(result.taxableIncomeLoss).toBe(0);
    expect(result.mixedRateLoss).toBe(false);
    expect(result.taxBaskets.map(({ basket }) => basket)).toEqual(['ALL', 'CAPITAL']);
  });

  it('offsets no more of the capital loss than the income its basket still has', () => {
    // 100 of dividends, 150 of other regular-rate expenses: the basket has no income to offset
    const result = computeCurrentTax({
      ...twoRates,
      taxableIncomeAmount: 0,
      specialTaxableIncomeAmount: 100 - 150 - 300,
      capitalResultAmount: -300,
      capitalLossOffsetRoom: 100,
    });

    expect(result.capitalLossOffset).toBe(0);
    expect(result.capitalLoss).toBe(300);
    expect(result.specialTaxableIncomeLoss).toBe(50);
    expect(result.currentTaxExpense).toBe(0);
  });

  it('uses the whole capital loss when the securities income covers it', () => {
    const result = computeCurrentTax({
      ...twoRates,
      taxableIncomeAmount: 0,
      specialTaxableIncomeAmount: 500 - 300,
      capitalResultAmount: -300,
      capitalLossOffsetRoom: 500,
    });

    expect(result.capitalLossOffset).toBe(300);
    expect(result.capitalLoss).toBe(0);
    expect(result.currentTaxExpense).toBeCloseTo(200 * 0.23);
    expect(result.taxBaskets.map(({ basket }) => basket)).toEqual([
      'PREFERRED_RATE',
      'REGULAR_RATE',
    ]);
  });

  it('taxes a capital gain in its basket and marks the tax on it', () => {
    const result = computeCurrentTax({
      ...twoRates,
      taxableIncomeAmount: 0,
      specialTaxableIncomeAmount: 400 + 600,
      capitalResultAmount: 600,
    });

    expect(result.capitalLoss).toBe(0);
    expect(result.currentTaxExpense).toBeCloseTo(1000 * 0.23);
    expect(result.taxBaskets[1]!.capitalGainTax).toBeCloseTo(600 * 0.23);
  });

  it('marks no more capital gain tax than the tax of the basket', () => {
    // other regular-rate expenses of 500 leave 100 of the 600 gain taxable
    const result = computeCurrentTax({
      ...twoRates,
      taxableIncomeAmount: 0,
      specialTaxableIncomeAmount: 600 - 500,
      capitalResultAmount: 600,
    });

    expect(result.taxBaskets[1]!.tax).toBeCloseTo(100 * 0.23);
    expect(result.taxBaskets[1]!.capitalGainTax).toBeCloseTo(100 * 0.23);
  });
});

describe('computeCurrentTax with foreign tax withheld on securities income', () => {
  const twoRates = { taxRate: 0.075, specialTaxRate: 0.23 };

  it('keeps the income the foreign tax covers out of the capital loss offset, and credits the tax', () => {
    // regular-rate income: 400 deposit interest, 150 dividends with 23 of foreign tax withheld
    // (the tax on 100 of them), and a 3,100 capital loss
    const result = computeCurrentTax({
      ...twoRates,
      taxableIncomeAmount: -1800,
      specialTaxableIncomeAmount: 400 + 150 - 3100,
      capitalResultAmount: -3100,
      capitalLossOffsetRoom: 150,
      securitiesIncomeForeignTax: [{ income: 150, foreignTax: 23 }],
    });

    expect(result.capitalLossOffset).toBeCloseTo(50);
    expect(result.capitalLoss).toBeCloseTo(3050);
    // the deposit interest and the covered dividends are taxed; the credit pays for the latter
    expect(result.currentTaxExpense).toBeCloseTo(500 * 0.23);
    expect(result.foreignTaxCredit).toBeCloseTo(23);
  });

  it('credits no more foreign tax than the tax on the income it was withheld on', () => {
    // 60 withheld on 150 of dividends, whose tax is 34.5; the tax on the interest is not touched
    const result = computeCurrentTax({
      ...twoRates,
      taxableIncomeAmount: 0,
      specialTaxableIncomeAmount: 400 + 150 - 300,
      capitalResultAmount: -300,
      capitalLossOffsetRoom: 150,
      securitiesIncomeForeignTax: [{ income: 150, foreignTax: 60 }],
    });

    // the whole dividend is covered, so none of the loss is used on it
    expect(result.capitalLossOffset).toBe(0);
    expect(result.capitalLoss).toBe(300);
    expect(result.foreignTaxCredit).toBeCloseTo(150 * 0.23);
    expect(result.currentTaxExpense).toBeCloseTo(550 * 0.23);
  });

  it('caps each kind of income apart: excess tax on one is not credited against another', () => {
    const result = computeCurrentTax({
      ...twoRates,
      taxableIncomeAmount: 0,
      specialTaxableIncomeAmount: 100 + 200,
      capitalLossOffsetRoom: 300,
      securitiesIncomeForeignTax: [
        { income: 100, foreignTax: 50 },
        { income: 200, foreignTax: 10 },
      ],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(100 * 0.23 + 10);
  });

  it('splits the credit by the withholding tax category of each kind, to the cent', () => {
    const result = computeCurrentTax({
      ...twoRates,
      taxableIncomeAmount: 0,
      specialTaxableIncomeAmount: 100 + 200,
      capitalLossOffsetRoom: 300,
      securitiesIncomeForeignTax: [
        { income: 100, foreignTax: 50, withholdingTaxCategoryId: 'dividend-withholding' },
        { income: 200, foreignTax: 10.004, withholdingTaxCategoryId: 'bond-withholding' },
      ],
    });

    expect(result.foreignTaxCreditByTaxCategory).toEqual([
      { taxCategoryId: 'dividend-withholding', amount: 23 },
      { taxCategoryId: 'bond-withholding', amount: 10 },
    ]);
  });

  it('gives the kinds the tax of the basket in their order when it caps the credit', () => {
    // other regular-rate expenses of 200 leave 100 of the 300 taxable: a tax of 23
    const result = computeCurrentTax({
      ...twoRates,
      taxableIncomeAmount: 0,
      specialTaxableIncomeAmount: 100,
      capitalLossOffsetRoom: 300,
      securitiesIncomeForeignTax: [
        { income: 100, foreignTax: 20, withholdingTaxCategoryId: 'dividend-withholding' },
        { income: 200, foreignTax: 10, withholdingTaxCategoryId: 'bond-withholding' },
      ],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(23);
    expect(result.foreignTaxCreditByTaxCategory).toEqual([
      { taxCategoryId: 'dividend-withholding', amount: 20 },
      { taxCategoryId: 'bond-withholding', amount: 3 },
    ]);
  });

  it('credits no more than the tax of the basket the income is in', () => {
    // other regular-rate expenses of 120 leave 30 of the 150 dividends taxable
    const result = computeCurrentTax({
      ...twoRates,
      taxableIncomeAmount: 1000,
      specialTaxableIncomeAmount: 150 - 120,
      capitalLossOffsetRoom: 150,
      securitiesIncomeForeignTax: [{ income: 150, foreignTax: 30 }],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(30 * 0.23);
    expect(result.currentTaxExpense).toBeCloseTo(1000 * 0.075 + 30 * 0.23);
  });

  it('credits nothing with no foreign tax, and ignores a refund', () => {
    const base = {
      ...twoRates,
      taxableIncomeAmount: 0,
      specialTaxableIncomeAmount: 150,
      capitalLossOffsetRoom: 150,
    };

    expect(computeCurrentTax(base).foreignTaxCredit).toBe(0);
    expect(
      computeCurrentTax({ ...base, securitiesIncomeForeignTax: [{ income: 150, foreignTax: -5 }] })
        .foreignTaxCredit,
    ).toBe(0);
  });
});

describe('computeDeferredTax with a carried capital loss', () => {
  it('books an asset for the capital loss the year could not offset', () => {
    expect(
      computeDeferredTax({
        taxBaskets: [
          { basket: 'REGULAR_RATE', tax: 92, lossTax: 0 },
          { basket: 'CAPITAL', tax: 0, lossTax: 632.5 },
        ],
        openingDeferredTaxAsset: {},
      }),
    ).toEqual({
      currentTaxExpense: 92,
      deferredTaxAssetCreated: { CAPITAL: 632.5 },
      deferredTaxAssetUtilized: {},
    });
  });

  it('uses the capital asset against the tax on a capital gain only', () => {
    expect(
      computeDeferredTax({
        taxBaskets: [
          { basket: 'PREFERRED_RATE', tax: 75, lossTax: 0 },
          // 230 of tax, of which 138 on a capital gain
          { basket: 'REGULAR_RATE', tax: 230, capitalGainTax: 138, lossTax: 0 },
        ],
        openingDeferredTaxAsset: { CAPITAL: 632.5 },
      }),
    ).toEqual({
      currentTaxExpense: 167,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: { CAPITAL: 138 },
    });
  });

  it('uses the capital asset first, then the asset of the basket', () => {
    expect(
      computeDeferredTax({
        taxBaskets: [{ basket: 'REGULAR_RATE', tax: 230, capitalGainTax: 138, lossTax: 0 }],
        openingDeferredTaxAsset: { CAPITAL: 100, REGULAR_RATE: 500 },
      }),
    ).toEqual({
      currentTaxExpense: 0,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: { CAPITAL: 100, REGULAR_RATE: 130 },
    });
  });

  it('leaves the capital asset alone in a year with no capital gain', () => {
    expect(
      computeDeferredTax({
        taxBaskets: [{ basket: 'ALL', tax: 230, lossTax: 0 }],
        openingDeferredTaxAsset: { CAPITAL: 632.5 },
      }),
    ).toEqual({
      currentTaxExpense: 230,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: {},
    });
  });
});

describe('computeDeferredTax', () => {
  const oneRate = (annualTaxExpenseAmount: number) => [
    {
      basket: 'ALL' as const,
      tax: Math.max(0, annualTaxExpenseAmount),
      lossTax: Math.max(0, -annualTaxExpenseAmount),
    },
  ];

  it('creates a deferred tax asset of the negative tax of a loss year', () => {
    expect(
      computeDeferredTax({ taxBaskets: oneRate(-120_000), openingDeferredTaxAsset: { ALL: 30_000 } }),
    ).toEqual({
      currentTaxExpense: 0,
      deferredTaxAssetCreated: { ALL: 120_000 },
      deferredTaxAssetUtilized: {},
    });
  });

  it('uses the whole carried asset when the tax of the year covers it', () => {
    expect(
      computeDeferredTax({ taxBaskets: oneRate(143_000), openingDeferredTaxAsset: { ALL: 120_000 } }),
    ).toEqual({
      currentTaxExpense: 23_000,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: { ALL: 120_000 },
    });
  });

  it('uses the carried asset only up to the tax of the year', () => {
    expect(
      computeDeferredTax({ taxBaskets: oneRate(50_000), openingDeferredTaxAsset: { ALL: 120_000 } }),
    ).toEqual({
      currentTaxExpense: 0,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: { ALL: 50_000 },
    });
  });

  it('books the whole tax as current tax with no carried asset', () => {
    expect(computeDeferredTax({ taxBaskets: oneRate(143_000), openingDeferredTaxAsset: {} })).toEqual(
      { currentTaxExpense: 143_000, deferredTaxAssetCreated: {}, deferredTaxAssetUtilized: {} },
    );
  });

  it('ignores a credit balance on the asset', () => {
    expect(
      computeDeferredTax({ taxBaskets: oneRate(10_000), openingDeferredTaxAsset: { ALL: -5000 } }),
    ).toEqual({
      currentTaxExpense: 10_000,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: {},
    });
  });

  it('books nothing when the tax is exactly zero', () => {
    expect(
      computeDeferredTax({ taxBaskets: oneRate(0), openingDeferredTaxAsset: { ALL: 120_000 } }),
    ).toEqual({
      currentTaxExpense: 0,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: {},
    });
  });

  it('books the tax of one basket and the asset of the other in a mixed year', () => {
    expect(
      computeDeferredTax({
        taxBaskets: [
          { basket: 'PREFERRED_RATE', tax: 0, lossTax: 7500 },
          { basket: 'REGULAR_RATE', tax: 69_000, lossTax: 0 },
        ],
        openingDeferredTaxAsset: {},
      }),
    ).toEqual({
      currentTaxExpense: 69_000,
      deferredTaxAssetCreated: { PREFERRED_RATE: 7500 },
      deferredTaxAssetUtilized: {},
    });
  });

  it("never uses a basket's asset against the tax of the other basket", () => {
    expect(
      computeDeferredTax({
        taxBaskets: [
          { basket: 'PREFERRED_RATE', tax: 22_500, lossTax: 0 },
          { basket: 'REGULAR_RATE', tax: 0, lossTax: 0 },
        ],
        openingDeferredTaxAsset: { REGULAR_RATE: 23_000 },
      }),
    ).toEqual({
      currentTaxExpense: 22_500,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: {},
    });
  });

  it("uses a basket's own asset first, then the asset booked before baskets", () => {
    expect(
      computeDeferredTax({
        taxBaskets: [
          { basket: 'PREFERRED_RATE', tax: 10_000, lossTax: 0 },
          { basket: 'REGULAR_RATE', tax: 46_000, lossTax: 0 },
        ],
        openingDeferredTaxAsset: { ALL: 12_000, PREFERRED_RATE: 4000, REGULAR_RATE: 23_000 },
      }),
    ).toEqual({
      // preferred: 4,000 of its own and 6,000 of the shared asset; regular: 23,000 of its own
      // and the 6,000 left of the shared asset
      currentTaxExpense: 17_000,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: { ALL: 12_000, PREFERRED_RATE: 4000, REGULAR_RATE: 23_000 },
    });
  });

  it('uses the assets of every basket in a year with one rate', () => {
    expect(
      computeDeferredTax({
        taxBaskets: oneRate(50_000),
        openingDeferredTaxAsset: { PREFERRED_RATE: 7500, REGULAR_RATE: 23_000 },
      }),
    ).toEqual({
      currentTaxExpense: 19_500,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: { PREFERRED_RATE: 7500, REGULAR_RATE: 23_000 },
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
    await calculateYearTax(
      injector,
      YEAR,
      new Map([[YEAR, [revenue(1000)]]]),
      undefined,
      undefined,
      'reported',
    );

    expect(new Set(loadedOwners)).toEqual(new Set(['reported']));
  });
});
