import { GraphQLError } from 'graphql';
import { Injector } from 'graphql-modules';
import type {
  BusinessTripSummary,
  BusinessTripSummaryCategories,
} from '../../../__generated__/types.js';
import { Currency } from '../../../shared/enums.js';
import { differenceInTimelessDays } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { ExchangeRateNotAvailableError } from '../../exchange-rates/helpers/exchange.helper.js';
import {
  ExchangeProvider,
  type DefaultCurrencies,
} from '../../exchange-rates/providers/exchange.provider.js';
import {
  accommodationExpenseDataCollector,
  addFlight,
  addUncapped,
  applyCeiling,
  attendeeAccommodationTaxableAmounts,
  AttendeeInfo,
  BusinessTripError,
  calculateTotalReportSummaryCategory,
  carRentalCeiling,
  carRentalExpensesDataCollector,
  convertSummaryCategoryDataToRow,
  currenciesOfTrip,
  EducationCosts,
  emptySummaryCategory,
  getAccommodationTaxVariablesUSD,
  getAttendeeTravelAndSubsistenceMaxTax,
  getExpenseAmountsData,
  increasedLimitFactor,
  isRefundOfNoNight,
  onlyUnique,
  otherExpensesDataCollector,
  refundsLast,
  requireNightsCount,
  SummaryData,
  sumOfCategories,
  travelAndSubsistenceExpensesDataCollector,
} from '../helpers/business-trip-report.helper.js';
import {
  nightsOfAttendee,
  splitExpense,
  type SharedTripExpense,
} from '../helpers/trip-expense-shares.helper.js';
import { BusinessTripAttendeesProvider } from '../providers/business-trips-attendees.provider.js';
import { BusinessTripExpenseSharesProvider } from '../providers/business-trips-expense-shares.provider.js';
import { BusinessTripExpensesProvider } from '../providers/business-trips-expenses.provider.js';
import { BusinessTripTaxVariablesProvider } from '../providers/business-trips-tax-variables.provider.js';
import { BusinessTripsProvider } from '../providers/business-trips.provider.js';
import type {
  BusinessTripProto,
  IGetAllTaxVariablesResult,
  IGetBusinessTripsExpensesByBusinessTripIdsResult,
} from '../types.js';

/** What a summary is computed from, for the whole trip and for one traveller alike */
type TripSummaryBasis = {
  attendees: Map<string, AttendeeInfo>;
  expenses: Awaited<
    ReturnType<BusinessTripExpensesProvider['getBusinessTripExtendedExpensesByBusinessTripId']>
  >;
  taxVariables: IGetAllTaxVariablesResult;
  tripEnd: TimelessDateString;
  limitFactor: number;
  usdRate: number;
  currencies: DefaultCurrencies;
};

/** A summary that cannot be computed says why, in one sentence */
async function loadSummaryBasis(
  injector: Injector,
  dbBusinessTrip: BusinessTripProto,
): Promise<TripSummaryBasis | { reason: string }> {
  const attendees = await injector
    .get(BusinessTripAttendeesProvider)
    .getBusinessTripsAttendeesByBusinessTripIdLoader.load(dbBusinessTrip.id);

  if (!attendees?.length) {
    return { reason: 'Attendees are not set' };
  }

  let fromDate: TimelessDateString | undefined;
  let toDate: TimelessDateString | undefined;

  attendees.map(attendee => {
    const { arrival, departure } = attendee;

    if (arrival && (!fromDate || arrival < fromDate)) {
      fromDate = arrival;
    }

    if (departure && (!toDate || departure > toDate)) {
      toDate = departure;
    }
  });

  if (!fromDate || !toDate) {
    return { reason: 'Business trip dates are not set' };
  }

  const [expenses, taxVariables, stops, currencies] = await Promise.all([
    injector
      .get(BusinessTripExpensesProvider)
      .getBusinessTripExtendedExpensesByBusinessTripId(dbBusinessTrip.id),
    injector.get(BusinessTripTaxVariablesProvider).getTaxVariablesByDateLoader.load(toDate),
    injector.get(BusinessTripsProvider).getStopsByBusinessTripIdLoader.load(dbBusinessTrip.id),
    currenciesOfTrip(injector, dbBusinessTrip),
  ]);

  if (!taxVariables) {
    return { reason: 'Tax variables are not set' };
  }

  // the ceilings are set in dollars; the day the trip ended turns them into the local currency.
  // Only what is shown depends on it, so a missing rate leaves the local ceilings at 0
  const usdRate = await injector
    .get(ExchangeProvider)
    .getExchangeRates(Currency.Usd, currencies.defaultLocalCurrency, toDate, currencies)
    .catch(error => {
      if (error instanceof ExchangeRateNotAvailableError) {
        return 0;
      }
      throw error;
    });

  const attendeesMap = new Map<string, AttendeeInfo>();
  attendees.map(attendee => {
    const { arrival, departure } = attendee;

    let daysCount = 0;
    let nightsCount = 0;
    if (arrival && departure) {
      // days added for private reasons raise no ceiling
      daysCount = Math.max(
        differenceInTimelessDays(departure, arrival) + 1 - attendee.private_days,
        0,
      );
      nightsCount = Math.max(daysCount - 1, 0);
    }
    attendeesMap.set(attendee.id, {
      name: attendee.name,
      arrival,
      departure,
      daysCount,
      nightsCount,
    });
  });

  return {
    attendees: attendeesMap,
    expenses,
    taxVariables,
    tripEnd: toDate,
    limitFactor: increasedLimitFactor(dbBusinessTrip.destination, stops),
    usdRate,
    currencies,
  };
}

/** Runs one part of a summary: what the user can fix becomes one of its `errors` */
async function collect<T>(
  errors: string[],
  subject: string,
  part: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await part();
  } catch (e) {
    if (e instanceof BusinessTripError) {
      errors.push(e.message);
      return undefined;
    }
    console.error(`Error handling ${subject}`, e);
    throw new GraphQLError((e as Error)?.message ?? `Error handling ${subject}`);
  }
}

/**
 * Adds up the flights of each traveller apart, and then all of them: what came back for a ticket
 * lowers the excess of whom it was for, and of nobody else
 */
async function flightExpensesDataCollector(
  injector: Injector,
  { attendees, expenses, currencies }: TripSummaryBasis,
  summaryData: Partial<SummaryData>,
  errors: string[],
): Promise<void> {
  if (expenses.flightExpenses.length === 0) {
    return;
  }
  // it keeps its place among the rows, whatever is read first
  summaryData['FLIGHT'] = emptySummaryCategory();
  const attendeeIds = [...attendees.keys()];
  const flights = new Map(attendeeIds.map(id => [id, emptySummaryCategory()]));
  await refundsLast(expenses.flightExpenses, flight =>
    collect(errors, 'flight expenses', async () => {
      const [amounts, shares] = await Promise.all([
        getExpenseAmountsData(injector, flight, currencies),
        injector.get(BusinessTripExpenseSharesProvider).getSharesByExpenseIdLoader.load(flight.id),
      ]);
      for (const [attendeeId, portion] of splitExpense(flight, attendeeIds, shares)) {
        addFlight(flights.get(attendeeId)!, flight, amounts, portion);
      }
    }),
  );
  summaryData['FLIGHT'] = sumOfCategories(flights.values());
}

function toSummary(
  summaryData: Partial<SummaryData>,
  errors: string[],
  { currencies, usdRate, limitFactor }: TripSummaryBasis,
): BusinessTripSummary {
  summaryData['TOTAL'] = calculateTotalReportSummaryCategory(summaryData);

  return {
    rows: Object.entries(summaryData).map(([category, data]) =>
      convertSummaryCategoryDataToRow(
        category as BusinessTripSummaryCategories,
        data,
        currencies.defaultLocalCurrency,
      ),
    ),
    errors: errors.length ? errors.filter(onlyUnique) : undefined,
    usdRate: usdRate || null,
    ceilingIncrease: limitFactor - 1,
  };
}

function expensesByCategory({
  flightExpenses,
  accommodationsExpenses,
  travelAndSubsistenceExpenses,
  carRentalExpenses,
  otherExpenses,
}: TripSummaryBasis['expenses']) {
  return [
    ['FLIGHT', flightExpenses],
    ['ACCOMMODATION', accommodationsExpenses],
    ['TRAVEL_AND_SUBSISTENCE', travelAndSubsistenceExpenses],
    ['CAR_RENTAL', carRentalExpenses],
    ['OTHER', otherExpenses],
  ] as const;
}

/**
 * The trip's expenses by category, with what of them exceeds the tax ceilings. Amounts are
 * converted with the currencies of the business that owns the trip, whichever business is the
 * session's active one: the annual tax computation reads the trips of any business in scope.
 */
export async function businessTripSummary(
  injector: Injector,
  dbBusinessTrip: BusinessTripProto,
): Promise<BusinessTripSummary> {
  try {
    const basis = await loadSummaryBasis(injector, dbBusinessTrip);
    if ('reason' in basis) {
      return { rows: [], errors: [basis.reason] };
    }
    const { attendees, expenses, taxVariables, tripEnd, limitFactor, usdRate, currencies } = basis;

    const summaryData: Partial<SummaryData> = {};
    const errors: string[] = [];

    // an event for the employees is not a business trip: its cost is added up and no ceiling applies
    if (dbBusinessTrip.kind === 'WELFARE') {
      await Promise.all(
        expensesByCategory(expenses).map(async ([category, categoryExpenses]) => {
          const data = (summaryData[category] = emptySummaryCategory());
          await Promise.all(
            categoryExpenses.map(expense =>
              collect(errors, 'the expenses of a company event', async () =>
                addUncapped(data, await getExpenseAmountsData(injector, expense, currencies)),
              ),
            ),
          );
        }),
      );
      return toSummary(summaryData, errors, basis);
    }

    const [unAccommodatedDays] = await Promise.all([
      collect(errors, 'accommodation expenses', () =>
        accommodationExpenseDataCollector(
          injector,
          expenses.accommodationsExpenses,
          summaryData,
          limitFactor,
          taxVariables,
          { attendees, usdRate, currencies },
        ),
      ),
      flightExpensesDataCollector(injector, basis, summaryData, errors),
      collect(errors, 'other expenses', () =>
        otherExpensesDataCollector(injector, expenses.otherExpenses, summaryData, taxVariables, {
          attendees,
          usdRate,
          currencies,
        }),
      ),
      collect(errors, 'car rental expenses', () =>
        carRentalExpensesDataCollector(
          injector,
          expenses.carRentalExpenses,
          summaryData,
          taxVariables,
          { destinationCode: dbBusinessTrip.destination, tripEnd, usdRate, currencies },
        ),
      ),
    ]);

    await collect(errors, 'travel and subsistence expenses', () =>
      travelAndSubsistenceExpensesDataCollector(
        injector,
        expenses.travelAndSubsistenceExpenses,
        summaryData,
        taxVariables,
        {
          limitFactor,
          attendees,
          unAccommodatedDays: (unAccommodatedDays as number | undefined) ?? 0,
          usdRate,
          currencies,
        },
      ),
    );

    return toSummary(summaryData, errors, basis);
  } catch (e) {
    console.error(`Error fetching business trip expenses`, e);
    throw new GraphQLError((e as Error)?.message ?? `Error fetching business trip expenses`);
  }
}

/**
 * The summary of one traveller: their part of every expense of the trip, measured against the
 * ceilings of their own days and nights, as the report of a trip abroad is made for each person.
 *
 * It uses the rules of `businessTripSummary`, so on a trip of one traveller the two are equal. On a
 * trip of several, that one measures the subsistence and the car rental of all travellers together,
 * and one traveller's unused ceiling can cover another's excess; here it cannot.
 */
export async function businessTripAttendeeSummary(
  injector: Injector,
  dbBusinessTrip: BusinessTripProto,
  attendeeId: string,
): Promise<BusinessTripSummary> {
  const basis = await loadSummaryBasis(injector, dbBusinessTrip);
  if ('reason' in basis) {
    return { rows: [], errors: [basis.reason] };
  }
  const { attendees, expenses, taxVariables, tripEnd, limitFactor, usdRate, currencies } = basis;
  const attendee = attendees.get(attendeeId);
  if (!attendee?.arrival || !attendee.departure) {
    const message = 'The dates of this traveller are not set';
    return { rows: [], errors: [message] };
  }

  const errors: string[] = [];
  const isWelfare = dbBusinessTrip.kind === 'WELFARE';
  const attendeeIds = [...attendees.keys()];

  /** The traveller's part of an expense, and what the whole expense cost */
  const partOf = async (
    expense: SharedTripExpense & IGetBusinessTripsExpensesByBusinessTripIdsResult,
  ) => {
    const shares = await injector
      .get(BusinessTripExpenseSharesProvider)
      .getSharesByExpenseIdLoader.load(expense.id);
    const portion = splitExpense(expense, attendeeIds, shares).get(attendeeId) ?? 0;
    return portion === 0
      ? { portion, localAmount: 0, usdAmount: 0 }
      : { portion, ...(await getExpenseAmountsData(injector, expense, currencies)) };
  };

  const summaryData: Partial<SummaryData> = {};
  let nights = 0;
  let rentalDays = 0;
  const education = new EducationCosts();

  await Promise.all(
    expensesByCategory(expenses).map(async ([category, categoryExpenses]) => {
      const data = (summaryData[category] = emptySummaryCategory());
      await refundsLast<(typeof categoryExpenses)[number]>(categoryExpenses, expense =>
        collect(errors, "a traveller's expenses", async () => {
          const { portion, ...amounts } = await partOf(
            expense as SharedTripExpense & IGetBusinessTripsExpensesByBusinessTripIdsResult,
          );
          if (portion === 0) {
            return;
          }
          if (isWelfare) {
            addUncapped(data, amounts, portion);
            return;
          }
          if ('education_child_months' in expense) {
            if (expense.education_child_months === null) {
              addUncapped(data, amounts, portion);
            } else {
              education.add(expense.education_child_months, amounts, portion);
            }
            return;
          }
          if ('class' in expense) {
            addFlight(data, expense, amounts, portion);
            return;
          }
          if ('days' in expense && !expense.is_fuel_expense) {
            rentalDays += expense.days * portion;
          }
          if ('attendees_stay' in expense && !isRefundOfNoNight(expense)) {
            requireNightsCount(expense);
            nights += nightsOfAttendee(expense, attendeeId);
          }
          data.local.total += amounts.localAmount * portion;
          data.usd.total += amounts.usdAmount * portion;
        }),
      );
    }),
  );

  if (!isWelfare) {
    const lodging = summaryData['ACCOMMODATION']!;
    lodging.quantity = nights;
    summaryData['TRAVEL_AND_SUBSISTENCE']!.quantity = attendee.daysCount;
    summaryData['CAR_RENTAL']!.quantity = rentalDays;
    const lodgingPart = await collect(errors, "a traveller's lodging", () =>
      attendeeAccommodationTaxableAmounts(
        injector,
        attendeeId,
        attendee,
        getAccommodationTaxVariablesUSD(limitFactor, taxVariables),
        nights
          ? { nights, localAmount: lodging.local.total, usdAmount: lodging.usd.total }
          : undefined,
      ),
    );
    // without a night of theirs no cost is recognised, and what came back has no excess to lower
    const [localTaxable, usdTaxable] = nights
      ? [lodgingPart?.taxableLocal, lodgingPart?.taxableUsd]
      : [Math.max(lodging.local.total, 0), Math.max(lodging.usd.total, 0)];
    lodging.local.taxable = localTaxable ?? 0;
    lodging.local.maxTaxable = (lodgingPart?.maxTaxableUsd ?? 0) * usdRate;
    lodging.usd.taxable = usdTaxable ?? 0;
    lodging.usd.maxTaxable = lodgingPart?.maxTaxableUsd ?? 0;

    await collect(errors, "a traveller's ceilings", async () => {
      applyCeiling(
        summaryData['TRAVEL_AND_SUBSISTENCE']!,
        getAttendeeTravelAndSubsistenceMaxTax(
          attendee.daysCount,
          lodgingPart?.unAccommodatedAttendeeDays ?? 0,
          limitFactor,
          taxVariables,
        ),
        usdRate,
      );
      applyCeiling(
        summaryData['CAR_RENTAL']!,
        carRentalCeiling(rentalDays, dbBusinessTrip.destination, tripEnd, taxVariables),
        usdRate,
      );
      education.recogniseIn(summaryData['OTHER']!, [attendee], taxVariables, usdRate);
    });
  }

  return toSummary(summaryData, errors, basis);
}
