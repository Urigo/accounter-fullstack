import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../../admin-context/types.js';
import { BusinessTripAttendeesProvider } from '../../../business-trips/providers/business-trips-attendees.provider.js';
import { BusinessTripExpenseSharesProvider } from '../../../business-trips/providers/business-trips-expense-shares.provider.js';
import { BusinessTripExpensesTransactionsMatchProvider } from '../../../business-trips/providers/business-trips-expenses-transactions-match.provider.js';
import { BusinessTripExpensesProvider } from '../../../business-trips/providers/business-trips-expenses.provider.js';
import { BusinessTripTaxVariablesProvider } from '../../../business-trips/providers/business-trips-tax-variables.provider.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { ChargePriorPeriodProvider } from '../../../charges/providers/charge-prior-period.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';
import { ForeignSecuritiesProvider } from '../../../foreign-securities/providers/foreign-securities.provider.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { STANDARD_SORT_CODE_TAX_TREATMENTS } from '../../../sort-codes/helpers/tax-treatment.helper.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import type { DecoratedLedgerRecord } from '../profit-and-loss.helper.js';
import { getProfitLossReportAmounts } from '../profit-and-loss.helper.js';
import { businessTripsExcessExpensesWarnings, calculateTaxAmounts, calculateYearTax, priorPeriodReliefWarnings } from '../tax.helper.js';

/*
 * Charges marked as belonging to an earlier tax year: what they book later is taken out of the
 * taxable income of the year they are booked in, whole and once. All values are made up.
 */

const BANK = 'bank';
const FINES = 'fines';
const DONATIONS = 'donations';
const WITHHOLDING = 'withholding';
const SORT_CODES: Record<string, number> = {
  [BANK]: 100,
  income: 800,
  rnd: 920,
  rent: 940,
  [FINES]: 947,
  [DONATIONS]: 948,
  reserve: 931,
  // on a balance-sheet sort code, as the credit is read on any
  [WITHHOLDING]: 200,
  'capital-gain': 991,
  'securities-loss': 991,
};

const ADMIN_CONTEXT = {
  ownerId: 'owner',
  general: { taxCategories: { fineTaxCategoryId: FINES, donationsTaxCategoryId: DONATIONS } },
  foreignSecurities: {
    taxCategories: {
      FOREIGN_DIVIDEND_INCOME: 'income',
      FOREIGN_DIVIDEND_WITHHOLDING_TAX: WITHHOLDING,
      FOREIGN_SECURITIES_SALE_LOSS: 'securities-loss',
    },
  },
  authorities: { taxBusinessId: 'tax-authority' },
} as unknown as AdminContext;

function mockInjector(
  marks: Record<string, number>,
  others: [unknown, unknown][] = [],
): Injector {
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
    ...others,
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

describe('a marked charge of a business trip', () => {
  /*
   * A trip of 2 days with a ceiling of 100 dollars a day for subsistence, at 1 shekel to the dollar:
   * 500 were spent, so 300 are excess. One more expense, a flight of 1,000, has no ceiling.
   */
  const expense = (chargeId: string, amount: number, extra: object = {}) => ({
    id: `expense-${chargeId}`,
    charge_ids: [chargeId],
    amount: String(-amount),
    currency: 'ILS',
    value_date: '2025-01-20',
    ...extra,
  });
  const trip = { id: 'trip', owner_id: 'owner', name: 'Example trip', destination: null };

  async function computeTrip(
    marks: Record<string, number>,
    {
      crossing = false,
      year = 2025,
      meals = [expense('meals', 400), expense('taxi', 100)],
      hotels = [] as ReturnType<typeof expense>[],
      flights = [expense('flight', 1000, { class: 'ECONOMY' })],
      others = [] as ReturnType<typeof expense>[],
      kind = 'BUSINESS',
      payments = [
        { transaction_id: 'meals', amount: '-400' },
        { transaction_id: 'taxi', amount: '-100' },
      ],
      /** Shekels to the dollar, by day */
      rates = {} as Record<string, number>,
      ledgerLock = null as string | null,
    } = {},
  ) {
    const adminContext = {
      ...ADMIN_CONTEXT,
      defaultLocalCurrency: 'ILS',
      defaultCryptoConversionFiatCurrency: 'USD',
      ledgerLock,
    } as AdminContext;
    const injector = mockInjector(marks, [
      [
        AdminContextProvider,
        {
          adminContextByOwnerIdLoader: { load: async () => adminContext },
        },
      ],
      [
        ExchangeProvider,
        {
          getExchangeRates: async (from: string, to: string, day: string) =>
            from === to ? 1 : from === 'USD' ? (rates[day] ?? 1) : 1 / (rates[day] ?? 1),
        },
      ],
      [
        BusinessTripsProvider,
        {
          getStopsByBusinessTripIdLoader: { load: async () => [] },
          getBusinessTripsByDates: async () => (crossing ? [] : [{ ...trip, kind }]),
          getUndatedBusinessTripsWithLedgerByDates: async () => [],
          getBusinessTripsCrossingDates: async () => (crossing ? [{ ...trip, kind }] : []),
        },
      ],
      [
        BusinessTripAttendeesProvider,
        {
          getLastFlightByDateAndAttendeeId: async () => [],
          getBusinessTripsAttendeesByBusinessTripIdLoader: {
            load: async () => [
              {
                id: 'attendee',
                name: 'Example attendee',
                arrival: crossing ? '2024-12-31' : '2025-01-10',
                departure: crossing ? '2025-01-01' : '2025-01-11',
                private_days: 0,
              },
            ],
          },
        },
      ],
      [
        BusinessTripExpenseSharesProvider,
        { getSharesByExpenseIdLoader: { load: async () => [] } },
      ],
      // the payments of the shared expense
      [
        BusinessTripExpensesTransactionsMatchProvider,
        {
          getBusinessTripsExpenseMatchesByExpenseIdLoader: {
            load: async () => payments,
          },
        },
      ],
      [
        TransactionsProvider,
        {
          transactionByIdLoader: {
            load: async (id: string) => ({
              id,
              charge_id: id,
              currency: 'ILS',
              debit_date: '2025-01-20',
            }),
          },
        },
      ],
      [
        BusinessTripTaxVariablesProvider,
        {
          getTaxVariablesByDateLoader: {
            load: async () => ({
              max_accommodation_per_night_first_7_nights: '100',
              max_accommodation_per_night_nights_8_to_90: '100',
              max_tns_with_accommodation: '100',
              max_tns_without_accommodation: '100',
              max_car_rental_per_day: '100',
            }),
          },
        },
      ],
      [
        BusinessTripExpensesProvider,
        {
          getBusinessTripExtendedExpensesByBusinessTripId: vi.fn(async () => ({
            flightExpenses: flights,
            accommodationsExpenses: hotels,
            travelAndSubsistenceExpenses: meals,
            otherExpenses: others,
            carRentalExpenses: [],
          })),
        },
      ],
    ]);
    const books = new Map([
      [
        2025,
        [
          record('sale', BANK, 'income', 10_000),
          record('flight', 'rent', BANK, 1000),
          record('meals', 'rent', BANK, 400),
          record('taxi', 'rent', BANK, 100),
          ...([...meals, ...hotels, ...flights, ...others].some(({ charge_ids }) => charge_ids.includes('refund'))
            ? [record('refund', BANK, 'rent', 100)]
            : []),
        ],
      ],
    ]);
    const result = await calculateYearTax(injector, year, books, new Map(), adminContext);
    return {
      excess: result.businessTripsExcessExpensesAmount,
      priorPeriod: result.priorPeriodAdjustments.amount,
      taxable: result.taxableIncomeAmount,
      unsummarised: result.unsummarisedBusinessTrips,
      tripWarnings: businessTripsExcessExpensesWarnings(year, result),
    };
  }

  it('has the excess of an unmarked trip added back', async () => {
    expect(await computeTrip({})).toEqual({
      excess: 300,
      priorPeriod: 0,
      taxable: 8800,
      unsummarised: [],
      tripWarnings: [],
    });
  });

  it('is added back once: whole, and not its excess again', async () => {
    const result = await computeTrip({ flight: 2024, meals: 2024, taxi: 2024 });
    // nothing of the trip is left in the year, so the taxable income is the sale alone
    expect(result).toMatchObject({ excess: 0, priorPeriod: 1500, taxable: 10_000 });
  });

  it('leaves the other expenses of the trip their part of the excess, by amount', async () => {
    const result = await computeTrip({ meals: 2024 });
    // 400 of the 500: 240 of the 300 excess is in what was taken out, and 60 stays
    expect(result.excess).toBeCloseTo(60, 6);
    expect(result.priorPeriod).toBe(400);
    expect(result.taxable).toBeCloseTo(8500 + 400 + 60, 6);
  });

  it('takes its part of an expense that several charges paid', async () => {
    const shared = [expense('meals', 500, { charge_ids: ['meals', 'taxi'] })];
    const result = await computeTrip({ meals: 2024 }, { meals: shared });
    // it paid 400 of the 500, so 60 of the 300 excess stays
    expect(result.excess).toBeCloseTo(60, 6);
    expect(result.priorPeriod).toBe(400);
  });

  it('leaves the excess a marked refund had lowered', async () => {
    // ceiling 200: 500 less a refund of 100 is 200 over it, and without the refund 300
    const meals = [expense('meals', 500), expense('refund', -100)];
    expect((await computeTrip({}, { meals })).excess).toBeCloseTo(200, 6);
    expect((await computeTrip({ refund: 2024 }, { meals })).excess).toBeCloseTo(300, 6);
    // the refund leaves the year whole, and the 300 comes back instead of the 200
    const taxable = async (marks: Record<string, number>) =>
      (await computeTrip(marks, { meals })).taxable;
    expect((await taxable({ refund: 2024 })) - (await taxable({}))).toBeCloseTo(-100 + 100, 6);
    // with an expense of the same year: half of the 300 is its
    const both = [expense('meals', 250), expense('taxi', 250), expense('refund', -100)];
    expect((await computeTrip({ refund: 2024, taxi: 2024 }, { meals: both })).excess).toBeCloseTo(
      150,
      6,
    );
  });

  it('takes the exchange rate of what was spent, not of the refund', async () => {
    const usd = (chargeId: string, amount: number, day: string) =>
      expense(chargeId, amount, { currency: 'USD', value_date: day });
    const excessOf = async (spent: number, refundRate: number) =>
      (
        await computeTrip(
          { refund: 2024 },
          {
            meals: [usd('meals', spent, '2025-01-20'), usd('refund', -100, '2025-01-25')],
            rates: { '2025-01-20': 3, '2025-01-25': refundRate },
          },
        )
      ).excess;
    // ceiling 200 dollars, which is 600 shekels at the rate of the expense
    expect(await excessOf(101, 3.7)).toBeCloseTo(0, 6);
    expect(await excessOf(150, 3.7)).toBeCloseTo(0, 6);
    expect(await excessOf(500, 4)).toBeCloseTo(900, 6);
  });

  it('leaves the excess of accommodation with a marked refund, and says so', async () => {
    // 400 were paid and 100 of them refunded, on one expense
    const hotels = [
      expense('hotel', 300, {
        charge_ids: ['hotel', 'refund'],
        nights_count: 1,
        attendees_stay: [{ attendeeId: 'attendee', nightsCount: 1 }],
      }),
    ];
    const payments = [
      { transaction_id: 'hotel', amount: '-400' },
      { transaction_id: 'refund', amount: '100' },
    ];
    const unmarked = await computeTrip({}, { hotels, payments });
    const marked = await computeTrip({ refund: 2024 }, { hotels, payments });
    expect(unmarked.excess).toBeGreaterThan(300);
    expect(marked.excess).toBeCloseTo(unmarked.excess, 6);
    expect(unmarked.tripWarnings).toEqual([]);
    expect(marked.tripWarnings).toEqual([
      expect.stringMatching(/refund of accommodation.*Example trip/),
    ]);
  });

  it.each([
    [
      'a first class flight',
      {
        flights: [
          expense('flight', 1000, { class: 'FIRST_CLASS', business_class_price_usd: '600' }),
          expense('refund', -100, { class: null, business_class_price_usd: null }),
        ],
      },
      1,
    ],
    [
      'an economy flight',
      {
        flights: [
          expense('flight', 1000, { class: 'ECONOMY' }),
          expense('refund', -100, { class: null, business_class_price_usd: null }),
        ],
      },
      0,
    ],
    [
      'school fees',
      {
        others: [
          expense('school', 400, { education_child_months: 1 }),
          expense('refund', -100, { education_child_months: 0 }),
        ],
      },
      1,
    ],
    [
      'another expense',
      { others: [expense('refund', -100, { education_child_months: null })] },
      0,
    ],
  ])('leaves the excess with a marked refund of %s', async (_, trip, warnings) => {
    const unmarked = await computeTrip({}, trip);
    const marked = await computeTrip({ refund: 2024 }, trip);
    expect(marked.excess).toBeCloseTo(unmarked.excess, 6);
    expect(unmarked.tripWarnings).toEqual([]);
    expect(marked.tripWarnings).toHaveLength(warnings);
  });

  it('finds no excess in an event for the employees', async () => {
    const event = {
      kind: 'WELFARE',
      meals: [expense('meals', 500), expense('refund', -100)],
    };
    expect((await computeTrip({ refund: 2024 }, event)).excess).toBe(0);
  });

  it('finds the excess that a marked refund had hidden', async () => {
    const under = [expense('meals', 250), expense('refund', -100)];
    expect((await computeTrip({}, { meals: under })).excess).toBe(0);
    expect((await computeTrip({ refund: 2024 }, { meals: under })).excess).toBeCloseTo(50, 6);
    const whole = [expense('meals', 500), expense('refund', -500)];
    expect((await computeTrip({ refund: 2024 }, { meals: whole })).excess).toBeCloseTo(300, 6);
    const small = [expense('meals', 150), expense('refund', -100)];
    expect((await computeTrip({ refund: 2024 }, { meals: small })).excess).toBe(0);
  });

  it('does not stop the report over an expense the trip summary could not read', async () => {
    const unread = [expense('meals', 400, { value_date: null }), expense('taxi', 100)];
    const result = await computeTrip({ meals: 2024 }, { meals: unread });
    expect(result.unsummarised).toEqual(['Example trip']);
    expect(result.priorPeriod).toBe(400);
  });

  it('counts in no year of a crossing trip that is after the year it belongs to', async () => {
    const of2024 = (marks: Record<string, number>) =>
      computeTrip(marks, { crossing: true, year: 2024 });
    // booked in 2025, with one of the two days of the trip in 2024
    expect((await of2024({})).excess).toBeCloseTo(150, 6);
    expect((await of2024({ meals: 2023 })).excess).toBeCloseTo(30, 6);
    // of 2024 itself: its part of the days stays there
    expect((await of2024({ meals: 2024 })).excess).toBeCloseTo(150, 6);
  });

  it('changes no excess when its category has none', async () => {
    expect(await computeTrip({ flight: 2024 })).toMatchObject({ excess: 300, priorPeriod: 1000 });
  });

  it('counts, and warns of its refund, alike in a trip over the year end once 2025 is locked', async () => {
    const trip = {
      crossing: true,
      hotels: [expense('hotel', 400), expense('refund', -100)],
    };
    const marks = { meals: 2024, refund: 2024 };
    const open = await computeTrip(marks, trip);
    expect(open.tripWarnings).toContainEqual(expect.stringContaining('a refund of accommodation'));
    expect(await computeTrip(marks, { ...trip, ledgerLock: '2025-12-31' })).toEqual(open);
  });

  it('leaves the refund of a trip that a year kept as reported leaves out unnamed', async () => {
    const trip = {
      crossing: true,
      year: 2024,
      hotels: [expense('hotel', 400), expense('refund', -100)],
    };
    const refundWarnings = async (ledgerLock: string | null) =>
      (await computeTrip({ refund: 2023 }, { ...trip, ledgerLock })).tripWarnings.filter(warning =>
        warning.includes('a refund of accommodation'),
      );
    expect(await refundWarnings(null)).toHaveLength(1);
    expect(await refundWarnings('2024-12-31')).toEqual([]);
  });

  it('counts once in a trip that crosses the year end too', async () => {
    // one of the two days is in 2025
    expect((await computeTrip({}, { crossing: true })).excess).toBeCloseTo(150, 6);
    expect((await computeTrip({ meals: 2024 }, { crossing: true })).excess).toBeCloseTo(30, 6);
    expect(
      (await computeTrip({ meals: 2024, taxi: 2024 }, { crossing: true })).excess,
    ).toBeCloseTo(0, 6);
  });
});

describe('reliefs a marked charge gives up', () => {
  /** `execution`: the bank's report of the late dividend, when it can be found */
  const warningsOf = async (
    marks: Record<string, number>,
    execution?: object,
    more: DecoratedLedgerRecord[] = [],
  ) => {
    const books = ledger();
    books.get(2025)!.push(...more);
    books.get(2025)!.push({
      ...record('late-dividend', WITHHOLDING, 'income', 150),
      reference1: 'dividend-key',
    });
    const injector = mockInjector(marks, [
      [
        TransactionsProvider,
        {
          transactionsByChargeIDLoader: {
            load: async () => [{ id: 'dividend', origin_key: 'dividend-key', is_fee: false }],
          },
        },
      ],
      [
        ForeignSecuritiesProvider,
        {
          getChargeExecutionsByTransactionId: async () =>
            new Map(execution ? [['dividend', execution]] : []),
          executionsByChargeIdLoader: { load: async () => [] },
        },
      ],
    ]);
    const { priorPeriodReliefs } = await calculateYearTax(
      injector,
      2025,
      books,
      new Map(),
      ADMIN_CONTEXT,
    );
    return priorPeriodReliefWarnings(2025, priorPeriodReliefs);
  };

  it('are warned of: foreign tax withheld, donations and R&D', async () => {
    expect(
      await warningsOf({
        'late-dividend': 2024,
        'late-donation': 2024,
        'rnd-2025': 2024,
        'late-reserve': 2024,
      }),
    ).toEqual([
      expect.stringContaining('include 150 of foreign tax withheld'),
      expect.stringContaining('include 50 of donations'),
      // without the reserve of 20, which is in no spread anyway
      expect.stringContaining('include 900 of research and development expenses'),
    ]);
  });

  it('are warned of when another marked charge refunds as much', async () => {
    const refund = record('donation-refund', BANK, DONATIONS, 50);
    expect(
      await warningsOf({ 'late-donation': 2024, 'donation-refund': 2024 }, undefined, [refund]),
    ).toEqual([expect.stringContaining('include 50 of donations')]);
  });

  it('are none for tax withheld and reversed on another marked charge', async () => {
    const reversal = {
      ...record('dividend-reversal', 'income', WITHHOLDING, 150),
      reference1: 'reversal-key',
    };
    expect(
      await warningsOf({ 'late-dividend': 2024, 'dividend-reversal': 2024 }, undefined, [reversal]),
    ).toEqual([]);
  });

  it('are warned of for a loss on securities', async () => {
    const loss = record('late-loss', 'securities-loss', BANK, 60);
    expect(await warningsOf({ 'late-loss': 2024 }, undefined, [loss])).toEqual([
      expect.stringContaining('include 60 of losses and expenses of securities'),
    ]);
  });

  it('tell the Israeli tax the bank withheld from the foreign tax', async () => {
    expect(
      await warningsOf(
        { 'late-dividend': 2024 },
        {
          trade_type: 'דבידנד תשלום',
          is_cancel_transaction: 'לא',
          settlement_currency: 'דולר ארה"ב',
          foreign_tax_value_settlement_currency: '20',
          israel_tax_value_by_payments_settlement_currency: '10',
          capital_tax_value_settlement_currency: '0',
        },
      ),
    ).toEqual([
      expect.stringContaining('include 100 of foreign tax withheld'),
      expect.stringContaining('include 50 of Israeli tax'),
    ]);
  });

  it('are none for an ordinary expense, or with no mark', async () => {
    expect(await warningsOf({ 'late-rent': 2024 })).toEqual([]);
    expect(await warningsOf({})).toEqual([]);
  });
});
