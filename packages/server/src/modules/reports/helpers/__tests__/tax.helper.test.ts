import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessTripAttendeesProvider } from '../../../business-trips/providers/business-trips-attendees.provider.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { businessTripSummary } from '../../../business-trips/resolvers/business-trip-summary.resolver.js';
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
  businessTripDaysShareInYear,
  businessTripsExcessExpensesWarnings,
  unsummarisedBusinessTripsWarning,
  yearEndBusinessTripParts,
  yearEndBusinessTripsLeftOutWarning,
} from '../tax.helper.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../financial-entities/helpers/classification-history.helper.js';
import { ChargePriorPeriodProvider } from '../../../charges/providers/charge-prior-period.provider.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';

vi.mock('../../../business-trips/resolvers/business-trip-summary.resolver.js', async original => {
  const actual = await original<
    typeof import('../../../business-trips/resolvers/business-trip-summary.resolver.js')
  >();
  return { ...actual, businessTripSummary: vi.fn(actual.businessTripSummary) };
});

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

const adminContext = (ownerId: string, ledgerLock?: string) => ({
  ownerId,
  ledgerLock,
  general: {
    taxCategories: {
      fineTaxCategoryId: 'fines',
      untaxableGiftsTaxCategoryId: 'gifts',
      salaryExcessExpensesTaxCategoryId: 'salary-excess',
    },
  },
  authorities: { taxBusinessId: 'tax-authority' },
  foreignSecurities: { taxCategories: {} },
});

function fakeInjector(
  taxExcludedCategoryIds: string[] = [],
  sortCodes: SortCodeRow[] = STANDARD_SORT_CODES,
  businessTrips: Array<{ id: string; name: string }> = [],
  undatedBusinessTrips: Array<{ id: string; name: string }> = [],
) {
  const providers = new Map<unknown, unknown>([
    // no classification was ever changed from a tax year on
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    // no charge is marked as belonging to an earlier year
    [
      ChargePriorPeriodProvider,
      { getYearsByOwnerIdLoader: { load: async () => new Map<string, number>() } },
    ],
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
    [
      BusinessTripsProvider,
      {
        getBusinessTripsByDates: async () => businessTrips,
        getUndatedBusinessTripsWithLedgerByDates: async () => undatedBusinessTrips, getBusinessTripsCrossingDates: async () => [],
      },
    ],
    // the summary of every trip the fake gives fails, for lack of attendees. The real query gives
    // no such trip (an integration test covers which trips it gives): any summary error will do
    [
      BusinessTripAttendeesProvider,
      { getBusinessTripsAttendeesByBusinessTripIdLoader: { load: async () => [] } },
    ],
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

describe('a business trip that crosses the year end', () => {
  // 28 December to 3 January: 4 days in the first year and 3 in the second
  const stay = { arrival: '2024-12-28', departure: '2025-01-03' } as const;
  const trip = { name: 'London 12/2024', excessExpenses: 700, hasErrors: false, attendees: [stay] };

  it('is shared between its years by the days in each, counted per attendee', () => {
    expect(businessTripDaysShareInYear([stay], 2024)).toBeCloseTo(4 / 7);
    expect(businessTripDaysShareInYear([stay], 2025)).toBeCloseTo(3 / 7);
    expect(businessTripDaysShareInYear([stay], 2026)).toBe(0);
    // a second attendee who left on 31 December: 8 of the 11 days are in the first year
    const two = [stay, { arrival: '2024-12-28', departure: '2024-12-31' } as const];
    expect(businessTripDaysShareInYear(two, 2024)).toBeCloseTo(8 / 11);
    expect(businessTripDaysShareInYear(two, 2025)).toBeCloseTo(3 / 11);
    // an attendee without both dates has no days, as in the trip summary
    expect(
      businessTripDaysShareInYear([stay, { arrival: '2024-12-01', departure: null }], 2024),
    ).toBeCloseTo(4 / 7);
    expect(businessTripDaysShareInYear([{ arrival: null, departure: null }], 2024)).toBe(0);
  });

  it('gives each year its part of the excess, and the parts add up to the whole', () => {
    const first = yearEndBusinessTripParts([trip], 2024, false);
    const second = yearEndBusinessTripParts([trip], 2025, false);
    expect(first).toEqual({ amount: 400, leftOut: [], unsummarised: [] });
    expect(second.amount).toBeCloseTo(300);
    expect(first.amount + second.amount).toBeCloseTo(700);
  });

  it('leaves a locked year as it was reported, and says what it leaves out', () => {
    const { amount, leftOut } = yearEndBusinessTripParts([trip], 2024, true);
    expect(amount).toBe(0);
    expect(leftOut).toEqual([{ name: 'London 12/2024', amount: 400 }]);
    expect(yearEndBusinessTripsLeftOutWarning(2024, leftOut)).toBe(
      "The excess expenses of 2024 leave out 400 of business trips that cross the year end: London 12/2024. This is the trips' excess expenses for their days in 2024. The ledger of 2024 is locked, so the year stays as it was reported: decide with the accountant whether to amend it",
    );
    // the open year still gets its own part only
    expect(yearEndBusinessTripParts([trip], 2025, false).amount).toBeCloseTo(300);
    // a trip within its ceilings leaves nothing out
    expect(yearEndBusinessTripParts([{ ...trip, excessExpenses: 0 }], 2024, true).leftOut).toEqual(
      [],
    );
    expect(yearEndBusinessTripsLeftOutWarning(2024, [])).toBeNull();
  });

  it('names a trip whose summary reported a problem in each of its years', () => {
    const broken = { ...trip, hasErrors: true };
    expect(yearEndBusinessTripParts([broken], 2024, false).unsummarised).toEqual([
      'London 12/2024',
    ]);
    expect(yearEndBusinessTripParts([broken], 2026, false).unsummarised).toEqual([]);
    expect(
      businessTripsExcessExpensesWarnings(2024, {
        unsummarisedBusinessTrips: ['London 12/2024'],
        yearEndBusinessTripsLeftOut: [{ name: 'Paris 12/2024', amount: 120.4 }],
      }),
    ).toHaveLength(2);
    expect(businessTripsExcessExpensesWarnings(2024, undefined)).toEqual([]);
  });

  it('reaches the tax computation: the trips the provider gives for the year are summarised', async () => {
    const injector = fakeInjector([], STANDARD_SORT_CODES);
    const provider = injector.get(BusinessTripsProvider) as unknown as {
      getBusinessTripsCrossingDates: (params: unknown) => Promise<unknown[]>;
    };
    const asked: unknown[] = [];
    provider.getBusinessTripsCrossingDates = async params => {
      asked.push(params);
      return [{ id: 'trip-9', name: 'London 12/2025' }];
    };
    const result = await calculateYearTax(injector, YEAR, new Map([[YEAR, [revenue(1000)]]]));
    expect(asked).toEqual([
      { fromDate: `${YEAR}-01-01`, toDate: `${YEAR}-12-31`, ownerId: expect.any(String) },
    ]);
    // the fake has no attendees: no days in the year, so the trip adds and names nothing
    expect(result.businessTripsExcessExpensesAmount).toBe(0);
    expect(result.yearEndBusinessTripsLeftOut).toEqual([]);
  });

  it.each([
    // reported before trips across the year end were counted: locking it restores what was reported
    [2024, { open: 400, locked: 0 }],
    [2025, { open: 400, locked: 400 }],
  ])('is in %i once its ledger is locked only if the year was reported with it', async (year, expected) => {
    const amountWhen = async (ledgerLock?: string) => {
      vi.mocked(businessTripSummary).mockResolvedValueOnce({
        rows: [{ type: 'TOTAL', excessExpenditure: { raw: 700 } }],
      } as never);
      const injector = fakeInjector([], STANDARD_SORT_CODES);
      Object.assign(injector.get(BusinessTripsProvider), {
        getBusinessTripsCrossingDates: async () => [{ id: 'trip-9', name: 'London' }],
      });
      Object.assign(injector.get(BusinessTripAttendeesProvider), {
        getBusinessTripsAttendeesByBusinessTripIdLoader: {
          load: async () => [{ arrival: `${year}-12-28`, departure: `${year + 1}-01-03` }],
        },
      });
      const result = await calculateYearTax(
        injector,
        year,
        new Map([[year, [revenue(1000)]]]),
        undefined,
        adminContext('owner', ledgerLock) as never,
      );
      return result.businessTripsExcessExpensesAmount;
    };

    expect(await amountWhen()).toBeCloseTo(expected.open);
    expect(await amountWhen(`${year}-12-31`)).toBeCloseTo(expected.locked);
  });
});

describe('business trips that could not be summarised', () => {
  it('names them, as their excess expenses are missing from the amount', async () => {
    const trips = [
      { id: 'trip-1', name: 'Berlin 05/2025' },
      { id: 'trip-2', name: 'New York 09/2025' },
    ];
    // a trip with no attendee dates is in no year: the tax computation only learns its name
    const undated = [{ id: 'trip-3', name: 'Undated trip' }];
    const result = await calculateYearTax(
      fakeInjector([], STANDARD_SORT_CODES, trips, undated),
      YEAR,
      new Map([[YEAR, [revenue(1000)]]]),
    );
    expect(result.businessTripsExcessExpensesAmount).toBe(0);
    expect(result.unsummarisedBusinessTrips).toEqual([
      'Undated trip',
      'Berlin 05/2025',
      'New York 09/2025',
    ]);
    expect(unsummarisedBusinessTripsWarning(YEAR, result.unsummarisedBusinessTrips)).toBe(
      `The excess expenses of ${YEAR} may be too low: these business trips could not be summarised in full, so their excess expenses may be missing: Undated trip, Berlin 05/2025, New York 09/2025. Complete the trips' attendees, dates and expenses`,
    );
  });

  it('says nothing when every trip was summarised', async () => {
    const result = await taxableIncome(new Map([[YEAR, [revenue(1000)]]]));
    expect(result.unsummarisedBusinessTrips).toEqual([]);
    expect(unsummarisedBusinessTripsWarning(YEAR, result.unsummarisedBusinessTrips)).toBeNull();
    expect(unsummarisedBusinessTripsWarning(YEAR, undefined)).toBeNull();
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
      incomeOffsetByLosses: 0,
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
      incomeOffsetByLosses: 0,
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
      incomeOffsetByLosses: 0,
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
      incomeOffsetByLosses: 0,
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
      incomeOffsetByLosses: 0,
    });
  });

  it('uses the whole carried asset when the tax of the year covers it', () => {
    expect(
      computeDeferredTax({ taxBaskets: oneRate(143_000), openingDeferredTaxAsset: { ALL: 120_000 } }),
    ).toEqual({
      currentTaxExpense: 23_000,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: { ALL: 120_000 },
      incomeOffsetByLosses: 0,
    });
  });

  it('uses the carried asset only up to the tax of the year', () => {
    expect(
      computeDeferredTax({ taxBaskets: oneRate(50_000), openingDeferredTaxAsset: { ALL: 120_000 } }),
    ).toEqual({
      currentTaxExpense: 0,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: { ALL: 50_000 },
      incomeOffsetByLosses: 0,
    });
  });

  it('books the whole tax as current tax with no carried asset', () => {
    expect(computeDeferredTax({ taxBaskets: oneRate(143_000), openingDeferredTaxAsset: {} })).toEqual(
      { currentTaxExpense: 143_000, deferredTaxAssetCreated: {}, deferredTaxAssetUtilized: {}, incomeOffsetByLosses: 0 },
    );
  });

  it('ignores a credit balance on the asset', () => {
    expect(
      computeDeferredTax({ taxBaskets: oneRate(10_000), openingDeferredTaxAsset: { ALL: -5000 } }),
    ).toEqual({
      currentTaxExpense: 10_000,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: {},
      incomeOffsetByLosses: 0,
    });
  });

  it('books nothing when the tax is exactly zero', () => {
    expect(
      computeDeferredTax({ taxBaskets: oneRate(0), openingDeferredTaxAsset: { ALL: 120_000 } }),
    ).toEqual({
      currentTaxExpense: 0,
      deferredTaxAssetCreated: {},
      deferredTaxAssetUtilized: {},
      incomeOffsetByLosses: 0,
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
      incomeOffsetByLosses: 0,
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
      incomeOffsetByLosses: 0,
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
      incomeOffsetByLosses: 0,
    });
  });

  it('tells how much income the used asset covers, at the rate of each basket', () => {
    expect(
      computeDeferredTax({
        taxBaskets: [
          { basket: 'PREFERRED_RATE', tax: 1000, lossTax: 0, rate: 0.1 },
          { basket: 'REGULAR_RATE', tax: 2000, lossTax: 0, rate: 0.2 },
        ],
        openingDeferredTaxAsset: { PREFERRED_RATE: 500, REGULAR_RATE: 1000 },
      }).incomeOffsetByLosses,
    ).toBeCloseTo(10_000, 6);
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
      incomeOffsetByLosses: 0,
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
