import type { Injector } from 'graphql-modules';
import type { AdminContext } from '../../../admin-context/types.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import type { IGetAllFinancialEntitiesResult } from '../../../financial-entities/types.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByDatesResult } from '../../../ledger/types.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import type { IGetAllSortCodesResult } from '../../../sort-codes/types.js';
import { loadAnnualTaxData } from '../annual-tax-data.helper.js';
import { calculateYearTax } from '../tax.helper.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../financial-entities/helpers/classification-history.helper.js';
import { ChargePriorPeriodProvider } from '../../../charges/providers/charge-prior-period.provider.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';

vi.mock('../tax.helper.js', async importOriginal => {
  const original = await importOriginal<typeof import('../tax.helper.js')>();
  return { ...original, calculateYearTax: vi.fn(original.calculateYearTax) };
});

const OWNER_ID = 'owner';

function record(
  invoiceDate: string,
  debit: string,
  credit: string,
  amount: number,
): IGetLedgerRecordsByDatesResult {
  return {
    invoice_date: invoiceDate,
    debit_entity1: debit,
    debit_local_amount1: String(amount),
    credit_entity1: credit,
    credit_local_amount1: String(amount),
    debit_entity2: null,
    debit_local_amount2: null,
    credit_entity2: null,
    credit_local_amount2: null,
  } as unknown as IGetLedgerRecordsByDatesResult;
}

const FINANCIAL_ENTITIES = [
  { id: 'bank', sort_code: 100 },
  { id: 'revenue', sort_code: 800 },
  { id: 'rnd', sort_code: 920 },
] as unknown as IGetAllFinancialEntitiesResult[];

const SORT_CODES = [
  { key: 800, name: 'Revenue', owner_id: OWNER_ID },
] as unknown as IGetAllSortCodesResult[];

const LEDGER = [
  record('2022-06-30', 'rnd', 'bank', 999), // outside the three-year R&D window
  record('2023-06-30', 'rnd', 'bank', 300),
  record('2024-06-30', 'rnd', 'bank', 600),
  record('2025-03-31', 'bank', 'revenue', 5000),
  record('2025-06-30', 'rnd', 'bank', 900),
];

function fakeInjector(ledger: IGetLedgerRecordsByDatesResult[] = LEDGER) {
  const getLedgerRecordsByDates = vi.fn(async () => ledger);
  const providers = new Map<unknown, unknown>([
    // no classification was ever changed from a tax year on
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    // no charge is marked as belonging to an earlier year
    [
      ChargePriorPeriodProvider,
      { getYearsByOwnerIdLoader: { load: async () => new Map<string, number>() } },
    ],
    [LedgerProvider, { getLedgerRecordsByDates }],
    [FinancialEntitiesProvider, { getAllFinancialEntities: async () => FINANCIAL_ENTITIES }],
    [
      SortCodesProvider,
      {
        getAllSortCodes: async () => SORT_CODES,
        // the tax treatments of the owner's sort codes, read by the tax computation
        getSortCodesByOwnerIdLoader: { load: async () => SORT_CODES },
      },
    ],
    // read by the tax computation (`calculateTaxAmounts`)
    [
      AdminContextProvider,
      {
        // the session's active business is another one: its settings must never be read
        getVerifiedAdminContext: vi.fn(async () => ({
          ownerId: 'active-business',
          general: { taxCategories: {} },
          authorities: { taxBusinessId: 'tax-authority' },
          foreignSecurities: { taxCategories: {} },
        })),
        adminContextByOwnerIdLoader: {
          load: vi.fn(async (ownerId: string) => ({
            ownerId,
            general: { taxCategories: {} },
            authorities: { taxBusinessId: 'tax-authority' },
            foreignSecurities: { taxCategories: {} },
          })),
        },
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
        getBusinessTripsByDates: async () => [],
        getUndatedBusinessTripsWithLedgerByDates: async () => [], getBusinessTripsCrossingDates: async () => [],
      },
    ],
    [TaxCategoriesProvider, { getAllTaxCategories: async () => [] }],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return { injector, getLedgerRecordsByDates };
}

describe('loadAnnualTaxData', () => {
  beforeEach(() => {
    vi.mocked(calculateYearTax).mockClear();
  });

  it("reads the owner's books up to the end of the year", async () => {
    const { injector, getLedgerRecordsByDates } = fakeInjector();
    const data = await loadAnnualTaxData(injector, OWNER_ID, 2025);

    expect(getLedgerRecordsByDates).toHaveBeenCalledWith({
      fromDate: '1990-01-01',
      toDate: '2025-12-31',
      ownerId: OWNER_ID,
    });
    expect(data.ledgerRecords).toBe(LEDGER);
    expect(data.financialEntities).toBe(FINANCIAL_ENTITIES);
    expect(data.financialEntitiesById.get('rnd')).toBe(FINANCIAL_ENTITIES[2]);
    expect(data.sortCodes).toBe(SORT_CODES);
    expect([...data.ledgerByYear.keys()]).toEqual([2022, 2023, 2024, 2025]);
    expect(data.ledgerByYear.get(2025)).toHaveLength(2);
  });

  it('computes the P&L of the year and R&D over the year and the two before it', async () => {
    const { injector } = fakeInjector();
    const data = await loadAnnualTaxData(injector, OWNER_ID, 2025);

    expect([...data.decoratedLedgerByYear.keys()]).toEqual([2023, 2024, 2025]);
    expect(data.decoratedLedgerRecords).toBe(data.decoratedLedgerByYear.get(2025));
    expect(data.decoratedLedgerRecords[0].credit_entity_sort_code1).toBe(800);
    expect(data.profitLoss.revenue.amount).toBe(5000);
    expect(data.profitLoss.profitBeforeTax.amount).toBe(4100);
    expect(data.profitLossByYear.get(2025)).toBe(data.profitLoss);
    expect([...data.profitLossByYear.keys()]).toEqual([2023, 2024, 2025]);
    expect(data.researchAndDevelopmentAddBack).toBe(900);
    expect(data.taxableCumulativeResearchAndDevelopment).toBe(-600);
  });

  it('handles an empty ledger: empty decorated years and no R&D', async () => {
    const { injector } = fakeInjector([]);
    const data = await loadAnnualTaxData(injector, OWNER_ID, 2025);

    expect(data.ledgerByYear.size).toBe(0);
    expect(data.ledgerByYear.has(2023)).toBe(false);
    expect(data.ledgerByYear.has(2024)).toBe(false);
    expect(data.decoratedLedgerByYear.get(2023)).toEqual([]);
    expect(data.decoratedLedgerByYear.get(2024)).toEqual([]);
    expect(data.decoratedLedgerRecords).toEqual([]);
    expect(data.profitLoss.profitBeforeTax.amount).toBeCloseTo(0);
    expect(data.researchAndDevelopmentAddBack).toBeCloseTo(0);
    expect(data.taxableCumulativeResearchAndDevelopment).toBeCloseTo(0);
  });

  it('buckets records on the last day of a year into that year', async () => {
    const lastDayOfYear = record('2025-12-31', 'rnd', 'bank', 30);
    const lastDayBeforeWindow = record('2022-12-31', 'rnd', 'bank', 60);
    const firstDayOfWindow = record('2023-01-01', 'rnd', 'bank', 90);
    const { injector } = fakeInjector([lastDayBeforeWindow, firstDayOfWindow, lastDayOfYear]);
    const data = await loadAnnualTaxData(injector, OWNER_ID, 2025);

    expect(data.ledgerByYear.get(2025)).toEqual([lastDayOfYear]);
    expect(data.ledgerByYear.get(2022)).toEqual([lastDayBeforeWindow]);
    expect(data.ledgerByYear.get(2023)).toEqual([firstDayOfWindow]);
    expect(data.decoratedLedgerByYear.has(2022)).toBe(false);
    expect(data.decoratedLedgerByYear.get(2023)).toHaveLength(1);
    expect(data.decoratedLedgerRecords).toHaveLength(1);
    expect(data.researchAndDevelopmentAddBack).toBe(30);
    // R&D of 2023 and 2025 only: the 2022-12-31 record is outside the three-year window
    expect(data.taxableCumulativeResearchAndDevelopment).toBe(-40);
  });

  it("hands the year's amounts to the tax report computation", async () => {
    const { injector } = fakeInjector();
    const data = await loadAnnualTaxData(injector, OWNER_ID, 2025);

    expect(calculateYearTax).toHaveBeenCalledOnce();
    expect(calculateYearTax).toHaveBeenCalledWith(
      injector,
      2025,
      data.decoratedLedgerByYear,
      data.profitLossByYear,
      undefined,
      OWNER_ID,
    );
    // 4100 profit + 900 R&D add-back − 600 (a third of the three years' R&D)
    expect(data.taxAmounts.taxableIncomeAmount).toBe(4400);
  });

  it("uses the given admin context instead of the session's", async () => {
    const { injector } = fakeInjector();
    const getVerifiedAdminContext = vi.spyOn(
      injector.get(AdminContextProvider),
      'getVerifiedAdminContext',
    );
    const adminContext = {
      ownerId: OWNER_ID,
      general: { taxCategories: {} },
      authorities: { taxBusinessId: 'tax-authority' },
      foreignSecurities: { taxCategories: {} },
    } as unknown as AdminContext;
    await loadAnnualTaxData(injector, OWNER_ID, 2025, undefined, adminContext);

    expect(vi.mocked(calculateYearTax).mock.calls[0]?.[4]).toBe(adminContext);
    expect(getVerifiedAdminContext).not.toHaveBeenCalled();
  });

  it("reads the owner's own admin context when none is given, never the session's", async () => {
    const { injector } = fakeInjector();
    const provider = injector.get(AdminContextProvider);
    await loadAnnualTaxData(injector, OWNER_ID, 2025);

    expect(provider.adminContextByOwnerIdLoader.load).toHaveBeenCalledWith(OWNER_ID);
    expect(provider.getVerifiedAdminContext).not.toHaveBeenCalled();
  });

  it('refuses an owner without an admin context instead of using the session settings', async () => {
    const { injector } = fakeInjector();
    vi.mocked(injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load).mockResolvedValue(
      null,
    );

    await expect(loadAnnualTaxData(injector, OWNER_ID, 2025)).rejects.toThrow(
      /has no admin context/,
    );
  });
});
