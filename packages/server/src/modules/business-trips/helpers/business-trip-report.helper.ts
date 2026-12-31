import { GraphQLError } from 'graphql';
import { Injector } from 'graphql-modules';
import type {
  BusinessTripSummaryCategories,
  BusinessTripSummaryRow,
} from '../../../__generated__/types.js';
import { CountryCode, Currency } from '../../../shared/enums.js';
import {
  addMonthsToTimelessDate,
  differenceInTimelessDays,
  formatCurrency,
  formatFinancialAmount,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import {
  ExchangeProvider,
  type DefaultCurrencies,
} from '../../exchange-rates/providers/exchange.provider.js';
import { getTransactionDebitDate } from '../../transactions/helpers/debit-date.helper.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import type { IGetTransactionsByIdsResult } from '../../transactions/types.js';
import type {
  BusinessTripProto,
  flight_class,
  IGetAllTaxVariablesResult,
  IGetBusinessTripsCarRentalExpensesByBusinessTripIdsResult,
  IGetBusinessTripsExpensesByBusinessTripIdsResult,
  IGetBusinessTripsFlightsExpensesByBusinessTripIdsResult,
  IGetBusinessTripsOtherExpensesByBusinessTripIdsResult,
  IGetBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIdsResult,
} from '../types.js';

export class BusinessTripError extends Error {
  constructor(message: string) {
    super(message);
  }
}

type SummaryAmounts = { total: number; taxable: number; maxTaxable: number };

/**
 * The totals of a category, in the business's own currency and in dollars. The two are kept by role
 * and not by currency: a business may keep its books in dollars, and both would then share one entry
 * and be counted twice.
 */
export type SummaryCategoryData = {
  local: SummaryAmounts;
  usd: SummaryAmounts;
  /** the nights or days that the ceiling was counted for, where the category has one */
  quantity?: number;
};
export type SummaryData = Record<BusinessTripSummaryCategories, SummaryCategoryData>;
export type AttendeeInfo = {
  name: string;
  arrival: TimelessDateString | null;
  departure: TimelessDateString | null;
  daysCount: number;
  nightsCount: number;
};

export function emptySummaryCategory(): SummaryCategoryData {
  return {
    local: { total: 0, taxable: 0, maxTaxable: 0 },
    usd: { total: 0, taxable: 0, maxTaxable: 0 },
  };
}

export function convertSummaryCategoryDataToRow(
  category: BusinessTripSummaryCategories,
  { local, usd, quantity }: SummaryCategoryData,
  localCurrency: Currency,
): BusinessTripSummaryRow {
  return {
    type: category,
    quantity,
    totalForeignCurrency: formatFinancialAmount(usd.total, Currency.Usd),
    taxableForeignCurrency: formatFinancialAmount(usd.taxable, Currency.Usd),
    maxTaxableForeignCurrency: formatFinancialAmount(usd.maxTaxable, Currency.Usd),
    totalLocalCurrency: formatFinancialAmount(local.total, localCurrency),
    taxableLocalCurrency: formatFinancialAmount(local.taxable, localCurrency),
    maxTaxableLocalCurrency: formatFinancialAmount(local.maxTaxable, localCurrency),
    excessExpenditure: formatFinancialAmount(
      Math.max(local.taxable - local.total, 0),
      localCurrency,
    ),
  };
}

export function calculateTotalReportSummaryCategory(
  data: Partial<SummaryData>,
): SummaryCategoryData {
  return sumOfCategories(Object.values(data));
}

export function sumOfCategories(categories: Iterable<SummaryCategoryData>): SummaryCategoryData {
  const sum = emptySummaryCategory();
  for (const category of categories) {
    for (const role of ['local', 'usd'] as const) {
      sum[role].total += category[role].total;
      sum[role].taxable += category[role].taxable;
      sum[role].maxTaxable += category[role].maxTaxable;
    }
  }
  return sum;
}

/**
 * Whether it is money that came back, or that somebody moved off the trip. Amounts are below 0 for
 * money spent. It lowers what the trip cost, whatever night, day or flight it was paid for.
 */
export function isRefund({
  amount,
}: Pick<IGetBusinessTripsExpensesByBusinessTripIdsResult, 'amount'>): boolean {
  return Number(amount) > 0;
}

/** Adds the expenses up with `add`, refunds only once everything they lower is in */
export async function refundsLast<T extends Parameters<typeof isRefund>[0]>(
  expenses: readonly T[],
  add: (expense: T) => Promise<unknown>,
): Promise<void> {
  await Promise.all(expenses.filter(expense => !isRefund(expense)).map(add));
  await Promise.all(expenses.filter(isRefund).map(add));
}

export function getExpenseCoreData(
  tripExpense: Pick<
    IGetBusinessTripsExpensesByBusinessTripIdsResult,
    'payed_by_employee' | 'amount' | 'date' | 'currency' | 'value_date' | 'id'
  >,
): {
  amount: number;
  currency: Currency;
  date: TimelessDateString;
} {
  if (tripExpense.payed_by_employee) {
    if (!tripExpense.currency || !tripExpense.amount || !tripExpense.date) {
      throw new BusinessTripError(
        `Currency, amount or date not found for employee-paid trip expense ID ${tripExpense.id}`,
      );
    }
    return {
      amount: Number(tripExpense.amount),
      currency: formatCurrency(tripExpense.currency),
      date: tripExpense.date,
    };
  }
  if (!tripExpense.currency || !tripExpense.amount || !tripExpense.value_date) {
    throw new BusinessTripError(
      `Currency, amount or date not found for business trip expense ID ${tripExpense.id}`,
    );
  }
  return {
    amount: Number(tripExpense.amount),
    currency: formatCurrency(tripExpense.currency),
    date: tripExpense.value_date,
  };
}

/**
 * The currencies of the business that owns the trip, which its amounts are converted with whichever
 * business is the session's active one: the annual tax computation reads the trips of any business
 * in scope
 */
export async function currenciesOfTrip(
  injector: Injector,
  { owner_id }: Pick<BusinessTripProto, 'owner_id'>,
): Promise<DefaultCurrencies> {
  const currencies = await injector
    .get(AdminContextProvider)
    .adminContextByOwnerIdLoader.load(owner_id);
  if (!currencies) {
    throw new GraphQLError(`No admin context is set for business ${owner_id}`);
  }
  return currencies;
}

/** The amount in the business's own currency and in dollars, the currency the ceilings are set in */
async function getLocalAndUsdAmounts(
  injector: Injector,
  currency: Currency,
  amount: number,
  date: TimelessDateString | Date,
  currencies: DefaultCurrencies,
) {
  const { defaultLocalCurrency } = currencies;
  const exchangeRatePromise =
    currency === defaultLocalCurrency
      ? Promise.resolve(1)
      : injector
          .get(ExchangeProvider)
          .getExchangeRates(currency, defaultLocalCurrency, date, currencies);
  const usdRatePromise =
    currency === Currency.Usd
      ? Promise.resolve(1)
      : injector.get(ExchangeProvider).getExchangeRates(currency, Currency.Usd, date, currencies);
  const [localRate, usdRate] = await Promise.all([exchangeRatePromise, usdRatePromise]);
  const localAmount = localRate * amount;
  const usdAmount = usdRate * amount;
  return { localAmount, usdAmount };
}

/** What an expense cost, with the currencies of the trip's owner, see `currenciesOfTrip` */
export async function getExpenseAmountsData(
  injector: Injector,
  businessTripExpense: IGetBusinessTripsExpensesByBusinessTripIdsResult,
  currencies: DefaultCurrencies,
) {
  try {
    const { amount, currency, date } = getExpenseCoreData(businessTripExpense);

    const { localAmount, usdAmount } = await getLocalAndUsdAmounts(
      injector,
      currency,
      amount,
      date,
      currencies,
    );

    return { localAmount, usdAmount };
  } catch (error) {
    // handle merged transaction of different currencies
    if (
      !(error instanceof Error) ||
      !error?.message?.includes('Currency, amount or date not found for business trip expense') ||
      !businessTripExpense.transaction_ids ||
      businessTripExpense.transaction_ids.length <= 1
    ) {
      throw error;
    }

    const transactions = await injector
      .get(TransactionsProvider)
      .transactionByIdLoader.loadMany(businessTripExpense.transaction_ids);

    const allTransactions = transactions.filter(
      transaction => transaction && !(transaction instanceof Error),
    ) as IGetTransactionsByIdsResult[];

    let localAmount = 0;
    let usdAmount = 0;

    await Promise.all(
      allTransactions.map(async transaction => {
        if (!transaction || transaction instanceof Error) {
          return;
        }
        const amount = Number(transaction.amount);
        const currency = transaction.currency as Currency;
        const date = getTransactionDebitDate(transaction);

        if (!amount || !currency || !date) {
          const errorMessage = `Currency, amount or date not found for transaction ID ${transaction.id}`;
          console.error(errorMessage);
          throw new BusinessTripError(errorMessage);
        }

        const { localAmount: transactionLocalAmount, usdAmount: transactionUsdAmount } =
          await getLocalAndUsdAmounts(injector, currency, amount, date, currencies);

        localAmount += transactionLocalAmount;
        usdAmount += transactionUsdAmount;
      }),
    );

    return { localAmount, usdAmount };
  }
}

const FULLY_RECOGNISED_FLIGHT_CLASSES: readonly flight_class[] = [
  'ECONOMY',
  'PREMIUM_ECONOMY',
  'BUSINESS',
];

/**
 * The recognised part of a flight. A ticket up to business class is recognised in full. A first
 * class ticket is recognised up to the price of a business class ticket on the same flight
 * (regulation 2(2)(a) of the income tax regulations on deducting certain expenses).
 *
 * Amounts are negative (money spent); `businessClassPrice` is a price, so it is positive.
 */
export function recognisedFlightAmount(
  flightClass: flight_class,
  amount: number,
  businessClassPrice: number | null,
): number | null {
  if (FULLY_RECOGNISED_FLIGHT_CLASSES.includes(flightClass)) {
    return amount;
  }
  return businessClassPrice === null ? null : Math.max(amount, -Math.abs(businessClassPrice));
}

/**
 * Adds a traveller's `portion` of a flight to their flights.
 *
 * What came back for one is added after the flights, see `refundsLast`, and needs no class. Unless it
 * has a class that is recognised in full, it lowers first what is not recognised of the tickets of
 * the same traveller.
 */
export function addFlight(
  { local, usd }: SummaryCategoryData,
  flight: Pick<
    IGetBusinessTripsFlightsExpensesByBusinessTripIdsResult,
    'id' | 'class' | 'business_class_price_usd'
  >,
  { localAmount, usdAmount }: { localAmount: number; usdAmount: number },
  portion = 1,
) {
  const isFullyRecognised =
    !!flight.class && FULLY_RECOGNISED_FLIGHT_CLASSES.includes(flight.class);
  if (usdAmount > 0 && !isFullyRecognised) {
    local.total += localAmount * portion;
    usd.total += usdAmount * portion;
    usd.taxable = Math.max(usd.taxable, usd.total);
    local.taxable = usd.total === 0 ? local.total : local.total * (usd.taxable / usd.total);
    usd.maxTaxable = usd.taxable;
    local.maxTaxable = local.taxable;
    return;
  }

  if (!flight.class) {
    throw new BusinessTripError(
      `Flights expenses: expense ID ${flight.id} is missing its flight class`,
    );
  }

  const usdTaxable = recognisedFlightAmount(
    flight.class,
    usdAmount,
    flight.business_class_price_usd === null ? null : Number(flight.business_class_price_usd),
  );
  if (usdTaxable === null) {
    throw new BusinessTripError(
      `Flights expenses: expense ID ${flight.id} is first class and needs the business class price of the same flight`,
    );
  }
  const localTaxable = usdAmount === 0 ? localAmount : localAmount * (usdTaxable / usdAmount);

  local.total += localAmount * portion;
  local.taxable += localTaxable * portion;
  local.maxTaxable += localTaxable * portion;
  usd.total += usdAmount * portion;
  usd.taxable += usdTaxable * portion;
  usd.maxTaxable += usdTaxable * portion;
}

export async function otherExpensesDataCollector(
  injector: Injector,
  otherExpenses: IGetBusinessTripsOtherExpensesByBusinessTripIdsResult[],
  partialSummaryData: Partial<SummaryData>,
  taxVariables: IGetAllTaxVariablesResult,
  { attendees, usdRate, currencies }: Pick<ReportMetaData, 'attendees' | 'usdRate' | 'currencies'>,
): Promise<void> {
  // populate category
  const category = (partialSummaryData['OTHER'] ??= emptySummaryCategory());
  const education = new EducationCosts();

  await Promise.all(
    otherExpenses.map(async businessTripExpense => {
      const amounts = await getExpenseAmountsData(injector, businessTripExpense, currencies);
      const childMonths = businessTripExpense.education_child_months;
      if (childMonths === null) {
        addUncapped(category, amounts);
      } else {
        education.add(childMonths, amounts);
      }
    }),
  );

  education.recogniseIn(category, [...attendees.values()], taxVariables, usdRate);

  return void 0;
}

/** Adds an expense that no ceiling applies to, or a traveller's `portion` of it, to its category */
export function addUncapped(
  category: SummaryCategoryData,
  amounts: { localAmount: number; usdAmount: number },
  portion = 1,
) {
  for (const [role, amount] of [
    ['local', amounts.localAmount],
    ['usd', amounts.usdAmount],
  ] as const) {
    category[role].total += amount * portion;
    category[role].taxable += amount * portion;
    category[role].maxTaxable += amount * portion;
  }
}

/** The school of the travellers' children is recognised only on a stay longer than this */
const EDUCATION_MONTHS_ABROAD = 10;

/**
 * What the school of the travellers' children cost. It is recognised only when the stay abroad is
 * longer than 10 months in a row, and then up to an amount per child and month (regulation 2(2)(g)
 * of the income tax regulations on deducting certain expenses). The bills are measured together, as
 * the fees and the books of one month may come on two.
 */
export class EducationCosts {
  private costs = emptySummaryCategory();
  private childMonths = 0;

  add(
    childMonths: number,
    { localAmount, usdAmount }: { localAmount: number; usdAmount: number },
    portion = 1,
  ) {
    this.childMonths += childMonths * portion;
    this.costs.local.total += localAmount * portion;
    this.costs.usd.total += usdAmount * portion;
  }

  /** Adds them to the category they belong to, recognised as far as the stay and the ceiling allow */
  recogniseIn(
    category: SummaryCategoryData,
    stays: readonly Pick<AttendeeInfo, 'arrival' | 'departure'>[],
    { max_education_per_child_month }: IGetAllTaxVariablesResult,
    usdRate: number,
  ) {
    if (this.costs.usd.total === 0) {
      return;
    }
    let ceiling = 0;
    if (stays.some(isLongStay)) {
      if (max_education_per_child_month === null) {
        throw new BusinessTripError('Tax variables are not set');
      }
      ceiling = Number(max_education_per_child_month) * this.childMonths * -1;
    }
    applyCeiling(this.costs, ceiling, usdRate);
    for (const role of ['local', 'usd'] as const) {
      category[role].total += this.costs[role].total;
      category[role].taxable += this.costs[role].taxable;
      category[role].maxTaxable += this.costs[role].maxTaxable;
    }
  }
}

function isLongStay({ arrival, departure }: Pick<AttendeeInfo, 'arrival' | 'departure'>): boolean {
  // the day of departure is a day abroad too, so the same day of the month is already one day more
  return (
    !!arrival &&
    !!departure &&
    departure >= addMonthsToTimelessDate(arrival, EDUCATION_MONTHS_ABROAD)
  );
}

export type ReportMetaData = {
  /** what the destination raises the lodging and subsistence ceilings by; see `increasedLimitFactor` */
  limitFactor: number;
  unAccommodatedDays: number;
  attendees: Map<string, AttendeeInfo>;
  /** what a dollar is worth in the business's own currency, for showing the ceilings in it */
  usdRate: number;
  /** those of the business that owns the trip */
  currencies: DefaultCurrencies;
};

export async function travelAndSubsistenceExpensesDataCollector(
  injector: Injector,
  businessTripExpenses: IGetBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIdsResult[],
  partialSummaryData: Partial<SummaryData>,
  taxVariables: IGetAllTaxVariablesResult,
  { limitFactor, unAccommodatedDays, attendees, usdRate, currencies }: ReportMetaData,
): Promise<void> {
  // populate category
  const category = (partialSummaryData['TRAVEL_AND_SUBSISTENCE'] ??= emptySummaryCategory());

  const totalBusinessDays = Array.from(attendees.values()).reduce(
    (acc, attendee) => acc + attendee.daysCount,
    0,
  );

  const maxTaxableUsd = getAttendeeTravelAndSubsistenceMaxTax(
    totalBusinessDays,
    unAccommodatedDays,
    limitFactor,
    taxVariables,
  );

  // set actual expense amounts
  await Promise.all(
    businessTripExpenses.map(async businessTripExpense => {
      const { localAmount, usdAmount } = await getExpenseAmountsData(
        injector,
        businessTripExpense,
        currencies,
      );

      category.local.total += localAmount;
      category.usd.total += usdAmount;
    }),
  );

  category.quantity = totalBusinessDays;
  applyCeiling(category, maxTaxableUsd, usdRate);

  return void 0;
}

export async function carRentalExpensesDataCollector(
  injector: Injector,
  businessTripExpenses: IGetBusinessTripsCarRentalExpensesByBusinessTripIdsResult[],
  partialSummaryData: Partial<SummaryData>,
  taxVariables: IGetAllTaxVariablesResult,
  {
    destinationCode,
    tripEnd,
    usdRate,
    currencies,
  }: { destinationCode: string | null; tripEnd: TimelessDateString } & Pick<
    ReportMetaData,
    'usdRate' | 'currencies'
  >,
): Promise<void> {
  // populate category
  const category = (partialSummaryData['CAR_RENTAL'] ??= emptySummaryCategory());

  let rentalDays = 0;

  // set actual expense amounts
  await Promise.all(
    businessTripExpenses.map(async businessTripExpense => {
      if (!businessTripExpense.is_fuel_expense) {
        rentalDays += businessTripExpense.days;
      }

      const { localAmount, usdAmount } = await getExpenseAmountsData(
        injector,
        businessTripExpense,
        currencies,
      );

      category.local.total += localAmount;
      category.usd.total += usdAmount;
    }),
  );

  category.quantity = rentalDays;
  applyCeiling(
    category,
    carRentalCeiling(rentalDays, destinationCode, tripEnd, taxVariables),
    usdRate,
  );

  return void 0;
}

/** The most that is recognised for `rentalDays` of a rented car, in dollars, as a negative amount */
export function carRentalCeiling(
  rentalDays: number,
  destinationCode: string | null,
  tripEnd: TimelessDateString,
  { max_car_rental_per_day }: IGetAllTaxVariablesResult,
): number {
  const maxDailyRentalAmount = Number(max_car_rental_per_day);
  if (Number.isNaN(maxDailyRentalAmount)) {
    throw new BusinessTripError('Tax variables are not set');
  }
  return maxDailyRentalAmount * rentalDays * carRentalLimitFactor(destinationCode, tripEnd) * -1;
}

/**
 * The increased destinations raise the lodging and the subsistence ceilings by a quarter, and not
 * the one for car rental (regulation 2(2), the paragraph above the list of countries). Until 2025
 * this summary raised the car ceiling too, and the tax reports of those years were filed with it, so
 * trips that ended before 2026 keep the figure they were reported with.
 */
const CAR_RENTAL_REGULAR_LIMIT_FROM = '2026-01-01';

export function carRentalLimitFactor(
  destinationCode: string | null,
  tripEnd: TimelessDateString,
): number {
  return tripEnd < CAR_RENTAL_REGULAR_LIMIT_FROM && isIncreasedLimitDestination(destinationCode)
    ? INCREASED_LIMIT_FACTOR
    : 1;
}

/** Recognises the category up to its ceiling. Amounts and the ceiling are negative (money spent) */
export function applyCeiling(
  { local, usd }: SummaryCategoryData,
  maxTaxableUsd: number,
  usdRate: number,
) {
  const taxableUsd = Math.max(usd.total, maxTaxableUsd);
  const taxablePortion = usd.total === 0 ? 0 : taxableUsd / usd.total;

  local.maxTaxable += maxTaxableUsd * usdRate;
  local.taxable += local.total * taxablePortion;
  usd.maxTaxable += maxTaxableUsd;
  usd.taxable += taxableUsd;
}

const INCREASED_LIMIT_FACTOR = 1.25;

type TripStop = {
  country_code: string;
  from_date: TimelessDateString;
  to_date: TimelessDateString;
  business_days: number | null;
};

/**
 * What the lodging and subsistence ceilings are multiplied by: 1.25 in the countries with increased
 * limits, 1 elsewhere. On a trip to several places each business day counts by the place it was
 * spent in, so the factor lies between the two.
 */
export function increasedLimitFactor(
  destinationCode: string | null,
  stops: readonly TripStop[] = [],
): number {
  let totalDays = 0;
  let increasedDays = 0;
  for (const stop of stops) {
    const days = stop.business_days ?? differenceInTimelessDays(stop.to_date, stop.from_date) + 1;
    totalDays += days;
    increasedDays += isIncreasedLimitDestination(stop.country_code) ? days : 0;
  }
  if (totalDays === 0) {
    return isIncreasedLimitDestination(destinationCode) ? INCREASED_LIMIT_FACTOR : 1;
  }
  return 1 + (INCREASED_LIMIT_FACTOR - 1) * (increasedDays / totalDays);
}

export function isIncreasedLimitDestination(destinationCode: string | null) {
  if (!destinationCode) {
    return false;
  }
  const increasedLimitDestinations: CountryCode[] = [
    CountryCode.Angola,
    CountryCode.Australia,
    CountryCode.Austria,
    CountryCode.Belgium,
    CountryCode.Cameroon,
    CountryCode.Canada,
    CountryCode.Denmark,
    CountryCode['United Arab Emirates (the)'],
    CountryCode.Finland,
    CountryCode.France,
    CountryCode.Germany,
    CountryCode.Greece,
    CountryCode['Hong Kong'],
    CountryCode.Iceland,
    CountryCode.Ireland,
    CountryCode.Italy,
    CountryCode.Japan,
    CountryCode['Korea (the Republic of)'],
    CountryCode["Korea (the Democratic People's Republic of)"],
    CountryCode.Luxembourg,
    CountryCode['Netherlands (the)'],
    CountryCode.Norway,
    CountryCode.Oman,
    CountryCode.Qatar,
    CountryCode.Spain,
    CountryCode.Sweden,
    CountryCode.Switzerland,
    CountryCode['Taiwan (Province of China)'],
    CountryCode['United Kingdom of Great Britain and Northern Ireland (the)'],
  ];
  return increasedLimitDestinations.includes(destinationCode.toLocaleUpperCase() as CountryCode);
}

export function onlyUnique(value: string, index: number, array: string[]) {
  return array.indexOf(value) === index;
}

export function getAttendeeTravelAndSubsistenceMaxTax(
  totalBusinessDays: number,
  unAccommodatedDays: number,
  limitFactor: number,
  taxVariables: IGetAllTaxVariablesResult,
): number {
  const { max_tns_with_accommodation, max_tns_without_accommodation } = taxVariables;
  const maxExpenseWithAccommodation = Number(max_tns_with_accommodation);
  const maxExpenseWithoutAccommodation = Number(max_tns_without_accommodation);

  if (Number.isNaN(maxExpenseWithAccommodation) || Number.isNaN(maxExpenseWithoutAccommodation)) {
    throw new BusinessTripError('Tax variables are not set');
  }

  const accommodatedDays = totalBusinessDays - unAccommodatedDays;

  const maxTaxableUsd =
    (maxExpenseWithAccommodation * accommodatedDays +
      maxExpenseWithoutAccommodation * unAccommodatedDays) *
    limitFactor *
    -1;

  return maxTaxableUsd;
}

export * from './business-trip-report-accommodation.helper.js';
