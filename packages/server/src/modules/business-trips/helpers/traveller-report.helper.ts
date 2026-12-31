import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { BusinessTripSummary } from '../../../__generated__/types.js';
import type { Currency } from '../../../shared/enums.js';
import { countryCodeToAlpha2 } from '../../../shared/helpers/country-codes.js';
import {
  differenceInTimelessDays,
  getTimelessDateYear,
  maxTimelessDate,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { BusinessTripAttendeesProvider } from '../providers/business-trips-attendees.provider.js';
import { BusinessTripCompanyCostsProvider } from '../providers/business-trips-company-costs.provider.js';
import { BusinessTripExpenseSharesProvider } from '../providers/business-trips-expense-shares.provider.js';
import { BusinessTripExpensesProvider } from '../providers/business-trips-expenses.provider.js';
import { BusinessTripTaxVariablesProvider } from '../providers/business-trips-tax-variables.provider.js';
import { BusinessTripsProvider } from '../providers/business-trips.provider.js';
import { businessTripAttendeeSummary } from '../resolvers/business-trip-summary.resolver.js';
import type {
  business_trip_transaction_type,
  BusinessTripProto,
  flight_class,
  IGetAllTaxVariablesResult,
  IGetBusinessTripsExpensesByBusinessTripIdsResult,
} from '../types.js';
import {
  BusinessTripError,
  carRentalLimitFactor,
  currenciesOfTrip,
  getExpenseAmountsData,
  isIncreasedLimitDestination,
} from './business-trip-report.helper.js';
import {
  nightsOfAttendee,
  splitExpense,
  type SharedTripExpense,
} from './trip-expense-shares.helper.js';

/** One expense of the trip, as far as it is the traveller's */
export type TravellerReportLine = {
  date: TimelessDateString | null;
  category: business_trip_transaction_type;
  details: string;
  paidBy: string;
  /** What was paid for the whole expense, in its own currency */
  paid: number | null;
  currency: string | null;
  /** From 0 to 1 */
  portion: number;
  /** The traveller's part, above 0 for money spent; null when it cannot be told */
  usdCost: number | null;
  localCost: number | null;
};

/** The report of one traveller's trip abroad, in Hebrew, the way an accountant files it */
export type TravellerReport = {
  isEvent: boolean;
  company: string;
  traveller: string;
  jobTitle: string | null;
  tripNumber: string;
  destination: string;
  purpose: string | null;
  firstDay: TimelessDateString | null;
  lastDay: TimelessDateString | null;
  privateDays: number;
  stops: {
    place: string;
    firstDay: TimelessDateString;
    lastDay: TimelessDateString;
    businessDays: number;
    hasHigherCeilings: boolean;
  }[];
  summary: BusinessTripSummary;
  lines: TravellerReportLine[];
  /** The ceilings of the year the trip ended in, in dollars; null when there are none */
  ceilings: { year: number; rows: TravellerReportCeiling[] } | null;
};

export type TravellerReportCeiling = {
  what:
    | 'FIRST_NIGHTS'
    | 'LATER_NIGHTS'
    | 'DAY_WITH_LODGING'
    | 'DAY_WITHOUT_LODGING'
    | 'CAR_DAY'
    | 'CHILD_MONTH';
  regular: number;
  /** With what the destination raises it by */
  onThisTrip: number;
};

type TripExpense = IGetBusinessTripsExpensesByBusinessTripIdsResult & SharedTripExpense;

const FLIGHT_CLASSES: Record<flight_class, string> = {
  ECONOMY: 'מחלקת תיירים',
  PREMIUM_ECONOMY: 'תיירים פרימיום',
  BUSINESS: 'מחלקת עסקים',
  FIRST_CLASS: 'מחלקה ראשונה',
};

const countryNames = new Intl.DisplayNames(['he'], { type: 'region' });

function countryName(code: string | null | undefined): string | null {
  const alpha2 = code ? countryCodeToAlpha2(code) : null;
  return (alpha2 && countryNames.of(alpha2)) ?? code ?? null;
}

const placeName = (city: string | null, countryCode: string | null) =>
  [city, countryName(countryCode)].filter(Boolean).join(', ');

const inOneLine = (parts: readonly (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(' · ');

function counted(count: number, one: string, many: string): string {
  return count === 1 ? one : `${count} ${many}`;
}

/** Both days included */
const daysBetween = (firstDay: TimelessDateString, lastDay: TimelessDateString) =>
  differenceInTimelessDays(lastDay, firstDay) + 1;

export async function buildTravellerReport(
  injector: Injector,
  businessTripId: string,
  attendeeId: string,
): Promise<TravellerReport> {
  const trip = await injector
    .get(BusinessTripsProvider)
    .getBusinessTripsByIdLoader.load(businessTripId);
  if (!trip) {
    throw new GraphQLError(`Business trip with id ${businessTripId} not found`);
  }
  const attendees = await injector
    .get(BusinessTripAttendeesProvider)
    .getBusinessTripsAttendeesByBusinessTripIdLoader.load(businessTripId);
  const attendee = attendees.find(({ id }) => id === attendeeId);
  if (!attendee) {
    throw new GraphQLError('This person is not a traveller of the trip');
  }

  const tripEnd = maxTimelessDate(...attendees.map(({ departure }) => departure));
  const [summary, lines, stops, company, taxVariables] = await Promise.all([
    businessTripAttendeeSummary(injector, trip, attendeeId),
    linesOfTraveller(
      injector,
      trip,
      attendeeId,
      attendees.map(({ id }) => id),
    ),
    injector.get(BusinessTripsProvider).getStopsByBusinessTripIdLoader.load(businessTripId),
    injector.get(BusinessesProvider).getBusinessByIdLoader.load(trip.owner_id),
    tripEnd
      ? injector.get(BusinessTripTaxVariablesProvider).getTaxVariablesByDateLoader.load(tripEnd)
      : null,
  ]);

  return {
    isEvent: trip.kind === 'WELFARE',
    company: company?.hebrew_name ?? company?.name ?? '',
    traveller: attendee.hebrew_name ?? attendee.name,
    jobTitle: attendee.job_title,
    tripNumber: attendee.travel_number ?? trip.name,
    destination: placeName(trip.destination_city, trip.destination),
    purpose: trip.trip_purpose,
    firstDay: attendee.arrival,
    lastDay: attendee.departure,
    privateDays: attendee.private_days,
    stops: stops.map(stop => ({
      place: placeName(stop.city, stop.country_code),
      firstDay: stop.from_date,
      lastDay: stop.to_date,
      businessDays: stop.business_days ?? daysBetween(stop.from_date, stop.to_date),
      hasHigherCeilings: isIncreasedLimitDestination(stop.country_code),
    })),
    summary,
    lines,
    ceilings:
      tripEnd && taxVariables && trip.kind !== 'WELFARE'
        ? {
            year: getTimelessDateYear(tripEnd),
            rows: ceilingsOf(
              taxVariables,
              1 + (summary.ceilingIncrease ?? 0),
              carRentalLimitFactor(trip.destination, tripEnd),
            ),
          }
        : null,
  };
}

function ceilingsOf(
  taxVariables: IGetAllTaxVariablesResult,
  increase: number,
  carIncrease: number,
): TravellerReportCeiling[] {
  const ceiling = (
    what: TravellerReportCeiling['what'],
    amount: string | null,
    factor = 1,
  ): TravellerReportCeiling[] =>
    amount === null ? [] : [{ what, regular: Number(amount), onThisTrip: Number(amount) * factor }];
  return [
    ceiling('FIRST_NIGHTS', taxVariables.max_accommodation_per_night_first_7_nights, increase),
    ceiling('LATER_NIGHTS', taxVariables.max_accommodation_per_night_nights_8_to_90, increase),
    ceiling('DAY_WITH_LODGING', taxVariables.max_tns_with_accommodation, increase),
    ceiling('DAY_WITHOUT_LODGING', taxVariables.max_tns_without_accommodation, increase),
    ceiling('CAR_DAY', taxVariables.max_car_rental_per_day, carIncrease),
    ceiling('CHILD_MONTH', taxVariables.max_education_per_child_month),
  ].flat();
}

/** The expenses the traveller carries a part of, by date */
async function linesOfTraveller(
  injector: Injector,
  trip: BusinessTripProto,
  attendeeId: string,
  attendeeIds: string[],
): Promise<TravellerReportLine[]> {
  const [
    {
      flightExpenses,
      accommodationsExpenses,
      travelAndSubsistenceExpenses,
      carRentalExpenses,
      otherExpenses,
    },
    currencies,
  ] = await Promise.all([
    injector
      .get(BusinessTripExpensesProvider)
      .getBusinessTripExtendedExpensesByBusinessTripId(trip.id),
    currenciesOfTrip(injector, trip),
  ]);

  const line = async (
    category: business_trip_transaction_type,
    expense: TripExpense,
    details: string,
  ): Promise<TravellerReportLine | null> => {
    const shares = await injector
      .get(BusinessTripExpenseSharesProvider)
      .getSharesByExpenseIdLoader.load(expense.id);
    const portion = splitExpense(expense, attendeeIds, shares).get(attendeeId) ?? 0;
    if (portion === 0) {
      return null;
    }
    const [amounts, paidBy] = await Promise.all([
      // what is missing for an amount is one of the errors of the summary
      getExpenseAmountsData(injector, expense, currencies).catch(error => {
        if (error instanceof BusinessTripError) {
          return null;
        }
        throw error;
      }),
      whoPaid(injector, expense),
    ]);
    return {
      date: expense.date,
      category,
      details,
      paidBy,
      paid: expense.amount === null ? null : -Number(expense.amount),
      currency: expense.currency,
      portion,
      usdCost: amounts && -amounts.usdAmount * portion,
      localCost: amounts && -amounts.localAmount * portion,
    };
  };

  const lines = await Promise.all([
    ...flightExpenses.map(expense =>
      line(
        'FLIGHT',
        expense,
        inOneLine([expense.path?.join(' – '), expense.class && FLIGHT_CLASSES[expense.class]]),
      ),
    ),
    ...accommodationsExpenses.map(expense => {
      const nights = nightsOfAttendee(expense, attendeeId);
      return line(
        'ACCOMMODATION',
        expense,
        inOneLine([
          countryName(expense.country),
          nights > 0 && counted(nights, 'לילה אחד', 'לילות'),
        ]),
      );
    }),
    ...travelAndSubsistenceExpenses.map(expense =>
      line('TRAVEL_AND_SUBSISTENCE', expense, expense.expense_type ?? ''),
    ),
    ...carRentalExpenses.map(expense =>
      line(
        'CAR_RENTAL',
        expense,
        expense.is_fuel_expense ? 'דלק' : counted(expense.days, 'יום אחד', 'ימים'),
      ),
    ),
    ...otherExpenses.map(expense =>
      line(
        'OTHER',
        expense,
        inOneLine([
          expense.description,
          expense.education_child_months !== null &&
            counted(
              expense.education_child_months,
              'חודש לימודים אחד של ילד',
              'חודשי לימודים, של כל הילדים יחד',
            ),
        ]),
      ),
    ),
  ]);
  return lines
    .filter(line => line !== null)
    .toSorted((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
}

async function whoPaid(injector: Injector, expense: TripExpense): Promise<string> {
  if (expense.payed_by_employee) {
    const employee = expense.employee_business_id
      ? await injector
          .get(BusinessesProvider)
          .getBusinessByIdLoader.load(expense.employee_business_id)
      : null;
    return employee?.hebrew_name ?? employee?.name ?? '';
  }
  const cost = expense.transaction_ids?.length
    ? null
    : await injector
        .get(BusinessTripCompanyCostsProvider)
        .getCompanyCostByExpenseIdLoader.load(expense.id);
  return inOneLine(['החברה', cost?.supplier, cost?.reference]);
}

/** The currency the business keeps its books in, as the summary of the traveller shows it */
export function localCurrencyOf({ summary }: TravellerReport): Currency | null {
  return summary.rows[0]?.totalLocalCurrency?.currency ?? null;
}
