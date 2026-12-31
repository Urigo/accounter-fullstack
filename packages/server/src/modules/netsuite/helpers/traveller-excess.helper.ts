import type { Injector } from 'graphql-modules';
import { isRefund } from '../../business-trips/helpers/business-trip-report.helper.js';
import {
  splitExpense,
  type SharedTripExpense,
} from '../../business-trips/helpers/trip-expense-shares.helper.js';
import { BusinessTripAttendeesProvider } from '../../business-trips/providers/business-trips-attendees.provider.js';
import { BusinessTripExpenseSharesProvider } from '../../business-trips/providers/business-trips-expense-shares.provider.js';
import { BusinessTripExpensesProvider } from '../../business-trips/providers/business-trips-expenses.provider.js';
import { businessTripAttendeeSummary } from '../../business-trips/resolvers/business-trip-summary.resolver.js';
import type { BusinessTripProto } from '../../business-trips/types.js';

type TripExpense = SharedTripExpense & Parameters<typeof isRefund>[0];

type TripExpenses = {
  flightExpenses: ReadonlyArray<
    TripExpense & { class: string | null; business_class_price_usd: string | null }
  >;
  accommodationsExpenses: ReadonlyArray<TripExpense & { nights_count: number | null }>;
  carRentalExpenses: ReadonlyArray<
    TripExpense & { days: number | null; is_fuel_expense: boolean | null }
  >;
};

/**
 * What a person has to fill in on the trip before its excess can be computed, as a sentence that
 * says what is missing. Lines that come from NetSuite do not carry these details. Nothing is missing
 * of what came back: it only lowers the costs.
 */
export function missingDetailProblem(expenses: TripExpenses): string | null {
  const flightExpenses = expenses.flightExpenses.filter(expense => !isRefund(expense));
  const accommodationsExpenses = expenses.accommodationsExpenses.filter(
    expense => !isRefund(expense),
  );
  const carRentalExpenses = expenses.carRentalExpenses.filter(expense => !isRefund(expense));
  if (flightExpenses.some(flight => !flight.class)) {
    return 'A flight of this trip has no class yet';
  }
  if (
    flightExpenses.some(
      flight => flight.class === 'FIRST_CLASS' && flight.business_class_price_usd === null,
    )
  ) {
    return 'A first class flight of this trip needs the price of business class on the same flight';
  }
  if (accommodationsExpenses.some(stay => !stay.nights_count)) {
    return 'A hotel bill of this trip has no number of nights yet';
  }
  if (carRentalExpenses.some(rental => !rental.is_fuel_expense && !rental.days)) {
    return 'A rented car of this trip has no number of days yet';
  }
  return null;
}

type TravellerExcess =
  | { rows: Awaited<ReturnType<typeof businessTripAttendeeSummary>>['rows']; problem: null }
  | { rows: null; problem: string };

/** What one traveller spent above the tax ceilings, or what stops it from being computed */
export async function excessOfTraveller(
  injector: Injector,
  trip: BusinessTripProto,
  attendeeId: string,
): Promise<TravellerExcess> {
  if (trip.kind !== 'WELFARE') {
    const [expenses, attendees] = await Promise.all([
      injector
        .get(BusinessTripExpensesProvider)
        .getBusinessTripExtendedExpensesByBusinessTripId(trip.id),
      injector
        .get(BusinessTripAttendeesProvider)
        .getBusinessTripsAttendeesByBusinessTripIdLoader.load(trip.id),
    ]);
    const attendeeIds = attendees.map(({ id }) => id);
    const ofTraveller = async <T extends TripExpense>(list: readonly T[]): Promise<T[]> => {
      const shares = await Promise.all(
        list.map(({ id }) =>
          injector.get(BusinessTripExpenseSharesProvider).getSharesByExpenseIdLoader.load(id),
        ),
      );
      return list.filter(
        (expense, index) => splitExpense(expense, attendeeIds, shares[index]).get(attendeeId) ?? 0,
      );
    };
    const problem = missingDetailProblem({
      flightExpenses: await ofTraveller(expenses.flightExpenses),
      accommodationsExpenses: await ofTraveller(expenses.accommodationsExpenses),
      carRentalExpenses: await ofTraveller(expenses.carRentalExpenses),
    });
    if (problem) {
      return { rows: null, problem };
    }
  }

  const { rows, errors } = await businessTripAttendeeSummary(injector, trip, attendeeId);
  return errors?.length ? { rows: null, problem: errors[0]! } : { rows, problem: null };
}
