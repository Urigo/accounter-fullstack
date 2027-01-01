import { CountryCode, Currency } from '../../shared/enums.js';

/**
 * The people, trips and expenses of the example company: five trips, each showing one thing that
 * makes the tax of a business trip abroad hard to get right, and a few expenses of the office in
 * every state an expense can be in. Everything here is made up.
 *
 * Days are counted from the day the examples are added (0, so all of them are negative), and the
 * days of a trip's expenses from its first day.
 */

export type PersonKey = 'maya' | 'noam' | 'tamar' | 'itay';

export const EXAMPLE_PEOPLE: Record<PersonKey, { name: string; jobTitle: string }> = {
  maya: { name: 'Maya Example', jobTitle: 'Customer engineer' },
  noam: { name: 'Noam Example', jobTitle: 'Head of sales' },
  tamar: { name: 'Tamar Example', jobTitle: 'Product manager' },
  itay: { name: 'Itay Example', jobTitle: 'Office manager' },
};

/** Who approves whose expenses before the bookkeeper does. */
export const EXAMPLE_MANAGERS: ReadonlyArray<{ employee: PersonKey; manager: PersonKey }> = [
  { employee: 'maya', manager: 'noam' },
  { employee: 'tamar', manager: 'noam' },
];

/** Where an expense ends up: a bookkeeper has yet to look at it, booked it, and so on. */
export type ExampleState = 'WAITING' | 'SENT_BACK' | 'APPROVED' | 'PAID';

export type ExampleExpense = {
  who: PersonKey;
  /** One of the types `setUpEmployeeExpenses` creates in English. */
  type: string;
  day: number;
  amount: number;
  currency: Currency;
  merchant: string;
  description?: string;
  vat?: number;
  nights?: number;
  flightClass?: 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST_CLASS';
  businessClassPriceUsd?: number;
  rentalDays?: number;
  isFuel?: boolean;
  /** Nights of each guest, for a hotel invoice that covers several people. */
  guests?: Partial<Record<PersonKey, number>>;
  /** The weight of each traveller, for a cost that several people share. */
  sharedBy?: Partial<Record<PersonKey, number>>;
  state: ExampleState;
};

export type ExampleTrip = {
  /** What the trip shows, for whoever adds the examples. */
  shows: string;
  kind: 'BUSINESS' | 'WELFARE';
  country: CountryCode;
  city: string;
  purpose: string;
  /** Days of the trip, both included, from the day the examples are added. */
  from: number;
  until: number;
  /** The first traveller names the trip. */
  travellers: ReadonlyArray<{ who: PersonKey; until?: number; privateDays?: number }>;
  /** For a trip to more than one place; days from the first day of the trip. */
  stops?: ReadonlyArray<{
    country: CountryCode;
    city: string;
    from: number;
    until: number;
    businessDays: number;
  }>;
  expenses: readonly ExampleExpense[];
};

export const EXAMPLE_TRIPS: readonly ExampleTrip[] = [
  {
    shows:
      'A long stay: from the eighth night a hotel is recognised in part, the two private days raise no ceiling, and the car costs more than its ceiling',
    kind: 'BUSINESS',
    country: CountryCode['United States of America (the)'],
    city: 'Boston',
    purpose: 'Visits to customers',
    from: -75,
    until: -62,
    travellers: [{ who: 'noam', privateDays: 2 }],
    expenses: [
      {
        who: 'noam',
        type: 'Flight',
        day: -9,
        amount: 1180,
        currency: Currency.Usd,
        merchant: 'Skyward Air',
        description: 'TLV–BOS and back',
        flightClass: 'ECONOMY',
        state: 'PAID',
      },
      {
        who: 'noam',
        type: 'Hotel',
        day: 11,
        amount: 4180,
        currency: Currency.Usd,
        merchant: 'Harbor View Hotel',
        nights: 11,
        state: 'PAID',
      },
      {
        who: 'noam',
        type: 'Car rental and its fuel',
        day: 8,
        amount: 540,
        currency: Currency.Usd,
        merchant: 'Bay Cars',
        rentalDays: 5,
        state: 'PAID',
      },
      {
        who: 'noam',
        type: 'Meals',
        day: 5,
        amount: 312.4,
        currency: Currency.Usd,
        merchant: 'Restaurants in Boston',
        description: 'Meals of the first week',
        state: 'PAID',
      },
    ],
  },
  {
    shows:
      'Two countries, only one of them with higher ceilings, a first class flight, and a trip that started less than 14 days after the one before it, so its nights go on from the eleven in Boston',
    kind: 'BUSINESS',
    country: CountryCode.Japan,
    city: 'Tokyo',
    purpose: 'Two trade fairs',
    from: -52,
    until: -44,
    travellers: [{ who: 'noam' }],
    stops: [
      { country: CountryCode.Japan, city: 'Tokyo', from: 0, until: 5, businessDays: 5 },
      { country: CountryCode.Thailand, city: 'Bangkok', from: 5, until: 8, businessDays: 3 },
    ],
    expenses: [
      {
        who: 'noam',
        type: 'Flight',
        day: -4,
        amount: 6200,
        currency: Currency.Usd,
        merchant: 'Skyward Air',
        description: 'TLV–HND, HND–BKK, BKK–TLV',
        flightClass: 'FIRST_CLASS',
        businessClassPriceUsd: 4900,
        state: 'APPROVED',
      },
      {
        who: 'noam',
        type: 'Hotel',
        day: 5,
        amount: 260_000,
        currency: Currency.Jpy,
        merchant: 'Shiba Garden Hotel',
        nights: 5,
        state: 'APPROVED',
      },
      {
        who: 'noam',
        type: 'Hotel',
        day: 8,
        amount: 630,
        currency: Currency.Usd,
        merchant: 'Riverside Bangkok',
        nights: 3,
        state: 'APPROVED',
      },
      {
        who: 'noam',
        type: 'Conference',
        day: 6,
        amount: 450,
        currency: Currency.Usd,
        merchant: 'Example Robotics Expo',
        description: 'Entrance to the fair',
        state: 'WAITING',
      },
    ],
  },
  {
    shows:
      'A company event for the employees and not a business trip: it is welfare, so no ceiling applies, and one invoice for the whole group is split between the four',
    kind: 'WELFARE',
    country: CountryCode.Greece,
    city: 'Heraklion',
    purpose: 'Company retreat',
    from: -38,
    until: -36,
    travellers: [{ who: 'itay' }, { who: 'maya' }, { who: 'noam' }, { who: 'tamar' }],
    expenses: [
      {
        who: 'itay',
        type: 'Hotel',
        day: 2,
        amount: 2400,
        currency: Currency.Eur,
        merchant: 'Example Bay Resort',
        description: 'Four rooms for two nights',
        nights: 8,
        guests: { itay: 2, maya: 2, noam: 2, tamar: 2 },
        state: 'APPROVED',
      },
      {
        who: 'itay',
        type: 'Other',
        day: 1,
        amount: 960,
        currency: Currency.Eur,
        merchant: 'Blue Coast Boats',
        description: 'A boat for the afternoon',
        sharedBy: { itay: 1, maya: 1, noam: 1, tamar: 1 },
        state: 'APPROVED',
      },
    ],
  },
  {
    shows:
      'Two travellers with different dates on one hotel invoice that one of them paid: each is measured against the ceilings of their own nights, 25% higher in Germany',
    kind: 'BUSINESS',
    country: CountryCode.Germany,
    city: 'Berlin',
    purpose: 'Robotics fair',
    from: -24,
    until: -20,
    travellers: [{ who: 'maya' }, { who: 'tamar', until: -21 }],
    expenses: [
      {
        who: 'maya',
        type: 'Flight',
        day: -10,
        amount: 412,
        currency: Currency.Usd,
        merchant: 'Skyward Air',
        description: 'TLV–BER and back',
        flightClass: 'ECONOMY',
        state: 'APPROVED',
      },
      {
        who: 'tamar',
        type: 'Flight',
        day: -10,
        amount: 398,
        currency: Currency.Usd,
        merchant: 'Skyward Air',
        description: 'TLV–BER and back',
        flightClass: 'ECONOMY',
        state: 'APPROVED',
      },
      {
        who: 'maya',
        type: 'Hotel',
        day: 4,
        amount: 3150,
        currency: Currency.Eur,
        merchant: 'Hotel Spree',
        description: 'Two rooms: Maya four nights, Tamar three',
        nights: 7,
        guests: { maya: 4, tamar: 3 },
        state: 'APPROVED',
      },
      {
        who: 'maya',
        type: 'Taxi and public transport',
        day: 0,
        amount: 48,
        currency: Currency.Eur,
        merchant: 'Taxi Berlin',
        description: 'Both of us, from the airport',
        sharedBy: { maya: 1, tamar: 1 },
        state: 'APPROVED',
      },
      {
        who: 'maya',
        type: 'Hosting guests',
        day: 2,
        amount: 186,
        currency: Currency.Eur,
        merchant: 'Restaurant am Ufer',
        description: 'Dinner with two customers from the fair',
        state: 'WAITING',
      },
      {
        who: 'tamar',
        type: 'Meals',
        day: 1,
        amount: 38.4,
        currency: Currency.Eur,
        merchant: 'Bistro Nord',
        state: 'WAITING',
      },
    ],
  },
  {
    shows:
      'A traveller who claims no lodging: the daily ceiling for meals and the rest is higher, and what was spent above it is excess',
    kind: 'BUSINESS',
    country: CountryCode.Greece,
    city: 'Athens',
    purpose: 'Workshop with a supplier',
    from: -9,
    until: -7,
    travellers: [{ who: 'tamar' }],
    expenses: [
      {
        who: 'tamar',
        type: 'Flight',
        day: -3,
        amount: 240,
        currency: Currency.Usd,
        merchant: 'Skyward Air',
        description: 'TLV–ATH and back',
        flightClass: 'ECONOMY',
        state: 'APPROVED',
      },
      {
        who: 'tamar',
        type: 'Meals',
        day: 2,
        amount: 700,
        currency: Currency.Eur,
        merchant: 'Restaurants in Athens',
        description: 'Meals of three days',
        state: 'APPROVED',
      },
    ],
  },
];

/** Expenses in the office; their days count from the day the examples are added. */
export const EXAMPLE_OFFICE_EXPENSES: readonly ExampleExpense[] = [
  {
    who: 'maya',
    type: 'Fuel and parking',
    day: -30,
    amount: 59,
    currency: Currency.Ils,
    vat: 9,
    merchant: 'Park & Go',
    state: 'PAID',
  },
  {
    who: 'itay',
    type: 'Office supplies',
    day: -14,
    amount: 354,
    currency: Currency.Ils,
    vat: 54,
    merchant: 'Office Corner',
    description: 'Paper and ink',
    state: 'APPROVED',
  },
  {
    who: 'noam',
    type: 'Phone and internet',
    day: -12,
    amount: 99,
    currency: Currency.Ils,
    vat: 15.1,
    merchant: 'Mobile Plus',
    state: 'WAITING',
  },
  {
    who: 'maya',
    type: 'Taxi and public transport',
    day: -6,
    amount: 236,
    currency: Currency.Ils,
    vat: 36,
    merchant: 'City Taxi',
    description: 'To a customer and back',
    state: 'SENT_BACK',
  },
];
