import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import type { SortCodeTaxTreatment } from '../../../sort-codes/helpers/tax-treatment.helper.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import type { DecoratedLedgerRecord } from '../profit-and-loss.helper.js';
import { calculateYearTax } from '../tax.helper.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../financial-entities/helpers/classification-history.helper.js';
import { ChargePriorPeriodProvider } from '../../../charges/providers/charge-prior-period.provider.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';

/*
 * #5207: one user, two businesses in one read scope, with different settings. The tax computation
 * of a business must read that business's own inputs whichever of the two is the session's active
 * one, and the active business's result must not pick up anything of the other.
 *
 * The fake providers behave as the real ones do under row-level security: a read with no owner
 * filter returns the rows of both businesses, and the session defaults are the active business's.
 * All ids and amounts are made up.
 */

// the excess expenditure of a trip is computed elsewhere; here each fake trip carries its own
vi.mock('../../../business-trips/resolvers/business-trip-summary.resolver.js', () => ({
  businessTripSummary: async (_injector: unknown, trip: { excess: number }) => ({
    rows: [{ type: 'TOTAL', excessExpenditure: { raw: trip.excess } }],
  }),
}));

const YEAR = 2025;
const ALPHA = 'aaaaaaaa-0000-0000-0000-000000000001';
const BETA = 'bbbbbbbb-0000-0000-0000-000000000002';
type Owner = typeof ALPHA | typeof BETA;
const name = (owner: Owner) => (owner === ALPHA ? 'alpha' : 'beta');

type SortCodeRow = { key: number; tax_treatment: SortCodeTaxTreatment | null };

/** Each business keeps its reserves and its regular-rate income under sort codes of its own */
const SORT_CODES: Record<Owner, SortCodeRow[]> = {
  [ALPHA]: [
    { key: 931, tax_treatment: 'RESERVES' },
    { key: 991, tax_treatment: 'REGULAR_RATE_INCOME' },
  ],
  [BETA]: [
    { key: 731, tax_treatment: 'RESERVES' },
    { key: 791, tax_treatment: 'REGULAR_RATE_INCOME' },
    // alpha's reserves key is an ordinary expense in beta's chart
    { key: 931, tax_treatment: null },
  ],
};

/** Alpha pays the regular rate; beta is under a tax incentive regime */
const TAX_RATES: Record<Owner, { tax_rate: string; original_tax_rate: string }> = {
  [ALPHA]: { tax_rate: '23', original_tax_rate: '23' },
  [BETA]: { tax_rate: '7.5', original_tax_rate: '23' },
};

const TRIPS = [
  { id: 'trip-alpha', owner_id: ALPHA, excess: 1000 },
  { id: 'trip-beta', owner_id: BETA, excess: 40 },
];

const adminContextOf = (owner: Owner) => ({
  ownerId: owner,
  general: {
    taxCategories: {
      fineTaxCategoryId: `fines-${name(owner)}`,
      untaxableGiftsTaxCategoryId: `gifts-${name(owner)}`,
      salaryExcessExpensesTaxCategoryId: `salary-excess-${name(owner)}`,
      donationsTaxCategoryId: `donations-${name(owner)}`,
    },
  },
  authorities: { taxBusinessId: 'tax-authority' },
  foreignSecurities: {
    taxCategories: { FOREIGN_SECURITIES_FAIR_VALUE_GAIN: `fair-value-${name(owner)}` },
  },
});

/** A request whose active business is `active`, with both businesses in its read scope */
function sessionOf(active: Owner) {
  const getVerifiedAdminContext = vi.fn(async () => adminContextOf(active));
  const getBusinessTripsByDates = vi.fn(async ({ ownerId }: { ownerId?: string | null }) =>
    TRIPS.filter(trip => !ownerId || trip.owner_id === ownerId),
  );
  const getCorporateTaxesByDateLoader = { load: vi.fn(async () => TAX_RATES[active]) };
  const providers = new Map<unknown, unknown>([
    // no classification was ever changed from a tax year on
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    // no charge is marked as belonging to an earlier year
    [
      ChargePriorPeriodProvider,
      { getYearsByOwnerIdLoader: { load: async () => new Map<string, number>() } },
    ],
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext,
        adminContextByOwnerIdLoader: {
          load: async (owner: Owner) => (owner in SORT_CODES ? adminContextOf(owner) : null),
        },
      },
    ],
    [
      SortCodesProvider,
      { getSortCodesByOwnerIdLoader: { load: async (owner: Owner) => SORT_CODES[owner] ?? [] } },
    ],
    [
      CorporateTaxesProvider,
      {
        // the by-date loader is the active business's: the computation must not use it
        getCorporateTaxesByDateLoader,
        getCorporateTaxByCorporateIdAndDate: async (owner: Owner) => TAX_RATES[owner],
      },
    ],
    [
      BusinessTripsProvider,
      { getBusinessTripsByDates, getUndatedBusinessTripsWithLedgerByDates: async () => [], getBusinessTripsCrossingDates: async () => [] },
    ],
    // read with no owner filter: the tax-excluded categories of both businesses
    [
      TaxCategoriesProvider,
      {
        getAllTaxCategories: async () =>
          [ALPHA, BETA].map(owner => ({
            id: `excluded-${name(owner as Owner)}`,
            owner_id: owner,
            tax_excluded: true,
          })),
      },
    ],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return {
    injector,
    getVerifiedAdminContext,
    getBusinessTripsByDates,
    getCorporateTaxesByDateLoader,
  };
}

let recordId = 0;
const BANK: [string, number] = ['bank', 100];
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

/**
 * The year's books of a business: revenue, and one expense on each of its own settings. `scale`
 * keeps the two businesses' amounts apart, so that a figure taken from the wrong one shows.
 */
function ledgerOf(owner: Owner, scale: number): Map<number, DecoratedLedgerRecord[]> {
  const n = name(owner);
  const [reservesKey, regularRateKey] = owner === ALPHA ? [931, 991] : [731, 791];
  return new Map([
    [
      YEAR,
      [
        entry(BANK, [`revenue-${n}`, 800], 10_000 * scale),
        entry([`fines-${n}`, 940], BANK, 1 * scale),
        entry([`gifts-${n}`, 940], BANK, 2 * scale),
        entry([`salary-excess-${n}`, 940], BANK, 3 * scale),
        entry([`donations-${n}`, 940], BANK, 4 * scale),
        entry([`fair-value-${n}`, 990], BANK, 5 * scale),
        entry([`reserve-${n}`, reservesKey], BANK, 6 * scale),
        entry(BANK, [`capital-gain-${n}`, regularRateKey], 7 * scale),
      ],
    ],
  ]);
}

const ALPHA_LEDGER = ledgerOf(ALPHA, 1000);
const BETA_LEDGER = ledgerOf(BETA, 10);

/** The figures of a tax computation that depend on the business's settings */
function settingsFigures(result: Awaited<ReturnType<typeof calculateYearTax>>) {
  return {
    fines: Math.abs(result.fines.amount),
    untaxableGifts: Math.abs(result.untaxableGifts.amount),
    salaryExcess: Math.abs(result.salaryExcessExpensesAmount),
    donations: Math.abs(result.donations.amount),
    securitiesFairValue: Math.abs(result.securitiesFairValue.amount),
    reserves: Math.abs(result.reserves.amount),
    regularRateIncome: Math.abs(result.specialTaxableIncome.amount),
    businessTripsExcess: result.businessTripsExcessExpensesAmount,
    taxRate: result.taxRate,
    regularTaxRate: result.specialTaxRate,
  };
}

const BETA_FIGURES = {
  fines: 10,
  untaxableGifts: 20,
  salaryExcess: 30,
  donations: 40,
  securitiesFairValue: 50,
  reserves: 60,
  regularRateIncome: 70,
  businessTripsExcess: 40,
  taxRate: 0.075,
  regularTaxRate: 0.23,
};

const ALPHA_FIGURES = {
  fines: 1000,
  untaxableGifts: 2000,
  salaryExcess: 3000,
  donations: 4000,
  securitiesFairValue: 5000,
  reserves: 6000,
  regularRateIncome: 7000,
  businessTripsExcess: 1000,
  taxRate: 0.23,
  regularTaxRate: 0.23,
};

describe('the tax computation of a business other than the active one (#5207)', () => {
  it("uses the reported business's own settings, rates and trips", async () => {
    const session = sessionOf(ALPHA);
    const result = await calculateYearTax(
      session.injector,
      YEAR,
      BETA_LEDGER,
      undefined,
      undefined,
      BETA,
    );

    expect(settingsFigures(result)).toEqual(BETA_FIGURES);
    expect(session.getVerifiedAdminContext).not.toHaveBeenCalled();
    expect(session.getCorporateTaxesByDateLoader.load).not.toHaveBeenCalled();
    expect(session.getBusinessTripsByDates).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: BETA }),
    );
  });

  it('gives the same result as when that business is the active one', async () => {
    const whileAlphaIsActive = await calculateYearTax(
      sessionOf(ALPHA).injector,
      YEAR,
      BETA_LEDGER,
      undefined,
      undefined,
      BETA,
    );
    // as the tax report and the tax expenses charge call it for the active business
    const whileBetaIsActive = await calculateYearTax(sessionOf(BETA).injector, YEAR, BETA_LEDGER);

    expect(whileAlphaIsActive).toEqual(whileBetaIsActive);
    expect(whileAlphaIsActive.taxableIncomeAmount).toBe(whileBetaIsActive.taxableIncomeAmount);
    expect(whileAlphaIsActive.currentTaxExpense).toBe(whileBetaIsActive.currentTaxExpense);
  });

  it("takes the business from the admin context it is given, as the 6111 report passes it", async () => {
    const session = sessionOf(ALPHA);
    const result = await calculateYearTax(
      session.injector,
      YEAR,
      BETA_LEDGER,
      undefined,
      adminContextOf(BETA) as never,
    );

    expect(settingsFigures(result)).toEqual(BETA_FIGURES);
  });

  it("leaves the active business's result free of the other business's data", async () => {
    const session = sessionOf(ALPHA);
    const result = await calculateYearTax(session.injector, YEAR, ALPHA_LEDGER);

    // in particular its trips: unfiltered, the read returns beta's trip as well (1,040)
    expect(settingsFigures(result)).toEqual(ALPHA_FIGURES);
    expect(session.getBusinessTripsByDates).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: ALPHA }),
    );
  });

  it('refuses a business without an admin context rather than using the active one', async () => {
    await expect(
      calculateYearTax(
        sessionOf(ALPHA).injector,
        YEAR,
        BETA_LEDGER,
        undefined,
        undefined,
        'cccccccc-0000-0000-0000-000000000003',
      ),
    ).rejects.toThrow(/has no admin context/);
  });

  it('refuses an admin context that is not the reported business', async () => {
    await expect(
      calculateYearTax(
        sessionOf(ALPHA).injector,
        YEAR,
        BETA_LEDGER,
        undefined,
        adminContextOf(ALPHA) as never,
        BETA,
      ),
    ).rejects.toThrow(/was given the admin context of/);
  });
});
