import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ExchangeRateNotAvailableError } from '../../../exchange-rates/helpers/exchange.helper.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { BusinessTripAttendeesProvider } from '../../providers/business-trips-attendees.provider.js';
import { BusinessTripExpenseSharesProvider } from '../../providers/business-trips-expense-shares.provider.js';
import { BusinessTripExpensesProvider } from '../../providers/business-trips-expenses.provider.js';
import { BusinessTripTaxVariablesProvider } from '../../providers/business-trips-tax-variables.provider.js';
import { BusinessTripsProvider } from '../../providers/business-trips.provider.js';
import type { BusinessTripProto } from '../../types.js';
import { businessTripAttendeeSummary, businessTripSummary } from '../business-trip-summary.resolver.js';

const DANA = 'dana';
const NOAM = 'noam';
const USD_RATE = 4;

const loader = <T>(value: T) => ({ load: () => Promise.resolve(value) });

type Attendee = { id: string; arrival: string; departure: string; private_days?: number };

function expense(category: string, usd: number, details: Record<string, unknown> = {}) {
  return {
    id: `${category}-${usd}`,
    category,
    amount: String(-usd),
    currency: 'USD',
    date: '2026-03-01',
    value_date: '2026-03-01',
    payed_by_employee: false,
    employee_business_id: null,
    transaction_ids: ['transaction'],
    ...details,
  };
}

function setUp({
  attendees = [{ id: DANA, arrival: '2026-03-01', departure: '2026-03-05' }],
  expenses = {},
  shares = {},
  destination = 'USA',
  kind = 'BUSINESS',
  stops = [],
  usdRate = USD_RATE,
}: {
  attendees?: Attendee[];
  expenses?: Record<string, unknown[]>;
  shares?: Record<string, unknown[]>;
  destination?: string;
  kind?: 'BUSINESS' | 'WELFARE';
  stops?: unknown[];
  /** null for a day that has no rate */
  usdRate?: number | null;
}) {
  const services = new Map<unknown, unknown>([
    [
      BusinessTripAttendeesProvider,
      {
        getBusinessTripsAttendeesByBusinessTripIdLoader: loader(
          attendees.map(attendee => ({ private_days: 0, name: attendee.id, ...attendee })),
        ),
        getLastFlightByDateAndAttendeeId: () => Promise.resolve([]),
      },
    ],
    [
      BusinessTripExpensesProvider,
      {
        getBusinessTripExtendedExpensesByBusinessTripId: () =>
          Promise.resolve({
            flightExpenses: [],
            accommodationsExpenses: [],
            travelAndSubsistenceExpenses: [],
            carRentalExpenses: [],
            otherExpenses: [],
            ...expenses,
          }),
      },
    ],
    [
      BusinessTripTaxVariablesProvider,
      {
        getTaxVariablesByDateLoader: loader({
          max_accommodation_per_night_first_7_nights: '365',
          max_accommodation_per_night_nights_8_to_90: '160',
          max_car_rental_per_day: '80',
          max_tns_with_accommodation: '102',
          max_tns_without_accommodation: '171',
          max_education_per_child_month: '914',
        }),
      },
    ],
    [BusinessTripsProvider, { getStopsByBusinessTripIdLoader: loader(stops) }],
    [
      AdminContextProvider,
      { adminContextByOwnerIdLoader: loader({ defaultLocalCurrency: 'ILS' }) },
    ],
    [
      ExchangeProvider,
      {
        getExchangeRates: (base: string, quote: string) =>
          usdRate === null && base !== quote
            ? Promise.reject(new ExchangeRateNotAvailableError(`No rate of ${base} on this day`))
            : Promise.resolve(base === quote ? 1 : base === 'USD' ? usdRate : 1 / usdRate!),
      },
    ],
    [
      BusinessTripExpenseSharesProvider,
      { getSharesByExpenseIdLoader: { load: (id: string) => Promise.resolve(shares[id] ?? []) } },
    ],
  ]);
  const injector = { get: (token: unknown) => services.get(token) } as unknown as Injector;
  const trip = { id: 'trip', destination, kind } as BusinessTripProto;
  return { injector, trip };
}

function rowsByType(summary: Awaited<ReturnType<typeof businessTripSummary>>) {
  return Object.fromEntries(
    summary.rows.map(row => [
      row.type,
      {
        total: row.totalForeignCurrency.raw,
        taxable: row.taxableForeignCurrency.raw,
        max: row.maxTaxableForeignCurrency.raw,
        excessLocal: row.excessExpenditure?.raw,
      },
    ]),
  );
}

/** Five days and four nights: hotel 4 x $400, meals $600, a car for two days at $100, a flight */
const ONE_TRAVELLER = {
  flightExpenses: [expense('FLIGHT', 900, { class: 'ECONOMY', attendees: [DANA] })],
  accommodationsExpenses: [
    expense('ACCOMMODATION', 1600, {
      nights_count: 4,
      attendees_stay: [{ attendeeId: DANA, nightsCount: 4 }],
    }),
  ],
  travelAndSubsistenceExpenses: [expense('TRAVEL_AND_SUBSISTENCE', 600)],
  carRentalExpenses: [expense('CAR_RENTAL', 200, { days: 2, is_fuel_expense: false })],
  otherExpenses: [expense('OTHER', 50, { education_child_months: null })],
};

/** What came back for the hotel, the flight and the car, without a word about nights, class or days */
const REFUNDS = {
  flightExpenses: [expense('FLIGHT', -100, { class: null, attendees: [] })],
  accommodationsExpenses: [
    expense('ACCOMMODATION', -100, { nights_count: null, attendees_stay: [] }),
  ],
  carRentalExpenses: [expense('CAR_RENTAL', -30, { days: 0, is_fuel_expense: false })],
};
/** The refunds come before what they lower, as they may from the database */
const WITH_REFUNDS = {
  ...ONE_TRAVELLER,
  flightExpenses: [...REFUNDS.flightExpenses, ...ONE_TRAVELLER.flightExpenses],
  accommodationsExpenses: [
    ...REFUNDS.accommodationsExpenses,
    ...ONE_TRAVELLER.accommodationsExpenses,
  ],
  carRentalExpenses: [...REFUNDS.carRentalExpenses, ...ONE_TRAVELLER.carRentalExpenses],
};

/** Eleven months abroad, with $15,000 of school for a child in ten of them and a $200 fair */
const YEAR_ABROAD = {
  attendees: [{ id: DANA, arrival: '2026-01-01', departure: '2026-11-30' }],
  expenses: {
    otherExpenses: [
      expense('OTHER', 14_000, { education_child_months: 10 }),
      expense('OTHER', 1000, { education_child_months: 0 }),
      expense('OTHER', 200, { education_child_months: null }),
    ],
  },
};

describe('businessTripSummary', () => {
  it('measures each category against its ceiling and adds the ceilings up', async () => {
    const { injector, trip } = setUp({ expenses: ONE_TRAVELLER });
    const summary = await businessTripSummary(injector, trip);
    const rows = rowsByType(summary);

    expect(summary.errors).toBeUndefined();
    expect(rows['ACCOMMODATION']).toEqual({
      total: -1600,
      taxable: -1460,
      max: -1460,
      excessLocal: 560,
    });
    expect(rows['TRAVEL_AND_SUBSISTENCE']).toMatchObject({ total: -600, taxable: -510, max: -510 });
    expect(rows['CAR_RENTAL']).toMatchObject({ total: -200, taxable: -160, max: -160 });
    expect(rows['FLIGHT']).toMatchObject({ taxable: -900, excessLocal: 0 });
    expect(rows['TOTAL']).toEqual({
      total: -3350,
      taxable: -3080,
      max: -(900 + 1460 + 510 + 160 + 50),
      excessLocal: (140 + 90 + 40) * USD_RATE,
    });
  });

  it('raises lodging and subsistence in a listed country, and not the car', async () => {
    const { injector, trip } = setUp({ expenses: ONE_TRAVELLER, destination: 'GBR' });
    const rows = rowsByType(await businessTripSummary(injector, trip));
    expect(rows['ACCOMMODATION']).toMatchObject({ taxable: -1600, max: -1825 });
    expect(rows['TRAVEL_AND_SUBSISTENCE']).toMatchObject({ taxable: -600, max: -637.5 });
    expect(rows['CAR_RENTAL']).toMatchObject({ taxable: -160, max: -160 });
  });

  it('says what its ceilings were counted for', async () => {
    const summary = async (options: Partial<Parameters<typeof setUp>[0]> = {}) => {
      const { injector, trip } = setUp({ expenses: ONE_TRAVELLER, ...options });
      return await businessTripSummary(injector, trip);
    };
    const { rows, usdRate, ceilingIncrease } = await summary();
    expect({ usdRate, ceilingIncrease }).toEqual({ usdRate: USD_RATE, ceilingIncrease: 0 });
    expect(Object.fromEntries(rows.map(({ type, quantity }) => [type, quantity ?? null]))).toEqual({
      ACCOMMODATION: 4,
      TRAVEL_AND_SUBSISTENCE: 5,
      CAR_RENTAL: 2,
      FLIGHT: null,
      OTHER: null,
      TOTAL: null,
    });
    expect((await summary({ destination: 'GBR' })).ceilingIncrease).toBeCloseTo(0.25);
    // two of the five business days were in a listed country
    const stops = [
      { country_code: 'GBR', from_date: '2026-03-01', to_date: '2026-03-02', business_days: null },
      { country_code: 'USA', from_date: '2026-03-03', to_date: '2026-03-05', business_days: null },
    ];
    expect((await summary({ stops })).ceilingIncrease).toBeCloseTo(0.1);
  });

  it('shows no local ceilings when the last day of the trip has no dollar rate', async () => {
    const { injector, trip } = setUp({
      expenses: { carRentalExpenses: [] },
      usdRate: null,
    });
    const summary = await businessTripSummary(injector, trip);
    expect(summary.usdRate).toBeNull();
    expect(summary.errors).toBeUndefined();
  });

  it('takes off what came back, and needs no nights, class or days for it', async () => {
    const { injector, trip } = setUp({ expenses: WITH_REFUNDS });
    const summary = await businessTripSummary(injector, trip);
    const rows = rowsByType(summary);

    expect(summary.errors).toBeUndefined();
    // the ceilings are still those of four nights and two days, so less is above them
    expect(rows['ACCOMMODATION']).toEqual({
      total: -1500,
      taxable: -1460,
      max: -1460,
      excessLocal: 40 * USD_RATE,
    });
    expect(rows['CAR_RENTAL']).toMatchObject({ total: -170, taxable: -160, max: -160 });
    expect(rows['FLIGHT']).toMatchObject({ total: -800, taxable: -800, excessLocal: 0 });
    expect(rows['TRAVEL_AND_SUBSISTENCE']).toMatchObject({ max: -510 });
    expect(summary.rows.find(({ type }) => type === 'ACCOMMODATION')?.quantity).toBe(4);
  });

  it('still asks for the nights and the class of what was paid for', async () => {
    const errorsOf = async (expenses: Record<string, unknown[]>) => {
      const { injector, trip } = setUp({ expenses });
      return (await businessTripSummary(injector, trip)).errors;
    };
    const lodging = expense('ACCOMMODATION', 400, { nights_count: null, attendees_stay: [] });
    expect(await errorsOf({ accommodationsExpenses: [lodging] })).toEqual([
      expect.stringContaining('is missing its nights count'),
    ]);
    const flight = expense('FLIGHT', 400, { class: null, attendees: [DANA] });
    expect(await errorsOf({ flightExpenses: [flight] })).toEqual([
      expect.stringContaining('is missing its flight class'),
    ]);
  });

  it('has no excess where more came back than was paid', async () => {
    const { injector, trip } = setUp({ expenses: REFUNDS });
    const summary = await businessTripSummary(injector, trip);
    const rows = rowsByType(summary);
    expect(summary.errors).toBeUndefined();
    expect(rows['ACCOMMODATION']).toMatchObject({ total: 100, taxable: 100, excessLocal: 0 });
    expect(rows['FLIGHT']).toMatchObject({ total: 100, excessLocal: 0 });
    expect(rows['TOTAL']).toMatchObject({ total: 230, excessLocal: 0 });
  });

  it('raises no ceiling for private days', async () => {
    const { injector, trip } = setUp({
      attendees: [{ id: DANA, arrival: '2026-03-01', departure: '2026-03-07', private_days: 2 }],
      expenses: ONE_TRAVELLER,
    });
    const rows = rowsByType(await businessTripSummary(injector, trip));
    expect(rows['TRAVEL_AND_SUBSISTENCE']).toMatchObject({ max: -510 });
  });

  it('recognises the school of children by the month, on a stay of more than 10 months', async () => {
    const other = async (departure: string) => {
      const { injector, trip } = setUp({
        ...YEAR_ABROAD,
        attendees: [{ id: DANA, arrival: '2026-01-01', departure }],
      });
      const summary = await businessTripSummary(injector, trip);
      expect(summary.errors).toBeUndefined();
      return rowsByType(summary)['OTHER'];
    };
    // the fair in full, and ten months of school
    expect(await other('2026-11-01')).toEqual({
      total: -15_200,
      taxable: -(200 + 9140),
      max: -(200 + 9140),
      excessLocal: (15_000 - 9140) * USD_RATE,
    });
    // ten months to the day
    expect(await other('2026-10-31')).toMatchObject({ total: -15_200, taxable: -200, max: -200 });
  });

  it('adds up a company event without measuring it', async () => {
    const { injector, trip } = setUp({ expenses: ONE_TRAVELLER, kind: 'WELFARE' });
    const rows = rowsByType(await businessTripSummary(injector, trip));
    expect(rows['TOTAL']).toEqual({ total: -3350, taxable: -3350, max: -3350, excessLocal: 0 });
  });
});

describe('businessTripAttendeeSummary', () => {
  it('equals the summary of the trip when the trip has one traveller', async () => {
    const { injector, trip } = setUp({ expenses: ONE_TRAVELLER });
    expect(rowsByType(await businessTripAttendeeSummary(injector, trip, DANA))).toEqual(
      rowsByType(await businessTripSummary(injector, trip)),
    );
  });

  it('lowers what each traveller carries by their part of what came back', async () => {
    const attendees = [
      { id: DANA, arrival: '2026-03-01', departure: '2026-03-05' },
      { id: NOAM, arrival: '2026-03-01', departure: '2026-03-05' },
    ];
    const hotelOf = (id: string, usd: number) =>
      expense('ACCOMMODATION', usd, {
        nights_count: 4,
        attendees_stay: [{ attendeeId: id, nightsCount: 4 }],
      });
    const expenses = {
      accommodationsExpenses: [
        ...REFUNDS.accommodationsExpenses,
        hotelOf(DANA, 1600),
        hotelOf(NOAM, 1200),
      ],
    };
    const lodging = async (shares: Record<string, unknown[]> = {}) => {
      const { injector, trip } = setUp({ attendees, expenses, shares });
      const [whole, dana, noam] = await Promise.all([
        businessTripSummary(injector, trip),
        businessTripAttendeeSummary(injector, trip, DANA),
        businessTripAttendeeSummary(injector, trip, NOAM),
      ]);
      return [whole, dana, noam].map(summary => {
        expect(summary.errors).toBeUndefined();
        const { total, taxable } = rowsByType(summary)['ACCOMMODATION']!;
        return [total, taxable];
      });
    };
    // nobody said whose it was, so each gets a half
    expect(await lodging()).toEqual([
      [-2700, -(1460 + 1150)],
      [-1550, -1460],
      [-1150, -1150],
    ]);
    const danas = [{ attendee_business_id: DANA, weight: 1 }];
    expect(await lodging({ 'ACCOMMODATION--100': danas })).toEqual([
      [-2700, -(1460 + 1200)],
      [-1500, -1460],
      [-1200, -1200],
    ]);
  });

  it('lowers the excess of a flight only for whom the refund was for', async () => {
    const attendees = [
      { id: DANA, arrival: '2026-03-01', departure: '2026-03-05' },
      { id: NOAM, arrival: '2026-03-01', departure: '2026-03-05' },
    ];
    const flights = async (attendeesOfRefund: string[], shares: Record<string, unknown[]> = {}) => {
      const { injector, trip } = setUp({
        attendees,
        expenses: {
          flightExpenses: [
            expense('FLIGHT', -500, { class: null, attendees: attendeesOfRefund }),
            expense('FLIGHT', 3000, {
              class: 'FIRST_CLASS',
              business_class_price_usd: '2000',
              attendees: [DANA],
            }),
            expense('FLIGHT', 1000, { class: 'ECONOMY', attendees: [NOAM] }),
          ],
        },
        shares,
      });
      const [whole, dana, noam] = await Promise.all([
        businessTripSummary(injector, trip),
        businessTripAttendeeSummary(injector, trip, DANA),
        businessTripAttendeeSummary(injector, trip, NOAM),
      ]);
      return [whole, dana, noam].map(summary => {
        expect(summary.errors).toBeUndefined();
        const { total, taxable } = rowsByType(summary)['FLIGHT']!;
        return [total, taxable];
      });
    };
    expect(await flights([NOAM])).toEqual([
      [-3500, -(2000 + 500)],
      [-3000, -2000],
      [-500, -500],
    ]);
    expect(await flights([DANA])).toEqual([
      [-3500, -(2000 + 1000)],
      [-2500, -2000],
      [-1000, -1000],
    ]);
    // nobody said who flew, but somebody said whose money it is
    const noams = [{ attendee_business_id: NOAM, weight: 1 }];
    expect((await flights([], { 'FLIGHT--500': noams }))[0]).toEqual([-3500, -2500]);
  });

  it('equals the summary of the trip also with what came back', async () => {
    const { injector, trip } = setUp({ expenses: WITH_REFUNDS });
    expect(rowsByType(await businessTripAttendeeSummary(injector, trip, DANA))).toEqual(
      rowsByType(await businessTripSummary(injector, trip)),
    );
  });

  it('recognises the school of children by the stay of their own parent', async () => {
    const { injector, trip } = setUp({
      ...YEAR_ABROAD,
      attendees: [
        ...YEAR_ABROAD.attendees,
        { id: NOAM, arrival: '2026-01-01', departure: '2026-02-01' },
      ],
    });
    const dana = rowsByType(await businessTripAttendeeSummary(injector, trip, DANA));
    const noam = rowsByType(await businessTripAttendeeSummary(injector, trip, NOAM));
    // nobody said whose it was, so each carries a half
    expect(dana['OTHER']).toMatchObject({ total: -7600, taxable: -(100 + 5 * 914) });
    expect(noam['OTHER']).toMatchObject({ total: -7600, taxable: -100 });
  });

  it('measures every traveller against the ceilings of their own nights and days', async () => {
    const { injector, trip } = setUp({
      attendees: [
        { id: DANA, arrival: '2026-03-01', departure: '2026-03-05' },
        { id: NOAM, arrival: '2026-03-01', departure: '2026-03-02' },
      ],
      expenses: {
        accommodationsExpenses: [
          expense('ACCOMMODATION', 2000, {
            nights_count: 5,
            attendees_stay: [
              { attendeeId: DANA, nightsCount: 4 },
              { attendeeId: NOAM, nightsCount: 1 },
            ],
          }),
        ],
        travelAndSubsistenceExpenses: [
          expense('TRAVEL_AND_SUBSISTENCE', 300),
          expense('TRAVEL_AND_SUBSISTENCE', 400, {
            payed_by_employee: true,
            employee_business_id: NOAM,
          }),
        ],
      },
      shares: {
        'TRAVEL_AND_SUBSISTENCE-300': [
          { attendee_business_id: DANA, weight: 2 },
          { attendee_business_id: NOAM, weight: 1 },
        ],
      },
    });

    const dana = rowsByType(await businessTripAttendeeSummary(injector, trip, DANA));
    const noam = rowsByType(await businessTripAttendeeSummary(injector, trip, NOAM));

    expect(dana['ACCOMMODATION']).toMatchObject({ total: -1600, taxable: -1460 });
    expect(noam['ACCOMMODATION']).toMatchObject({ total: -400, taxable: -365 });
    expect(dana['TRAVEL_AND_SUBSISTENCE']).toMatchObject({ total: -200, taxable: -200 });
    // 100 of the shared dinner and 400 of their own, over two days
    expect(noam['TRAVEL_AND_SUBSISTENCE']).toMatchObject({ total: -500, taxable: -204, max: -204 });
    expect(dana['TOTAL']!.total! + noam['TOTAL']!.total!).toBe(-2700);
  });

  it('says so when the dates of the traveller are missing', async () => {
    const { injector, trip } = setUp({});
    const summary = await businessTripAttendeeSummary(injector, trip, 'somebody else');
    expect(summary).toEqual({ rows: [], errors: ['The dates of this traveller are not set'] });
  });
});
