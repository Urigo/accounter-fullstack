import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { retypeImportedExpense } from '../../employee-expenses/helpers/retype-expense.helper.js';
import { BusinessTripAttendeesProvider } from '../providers/business-trips-attendees.provider.js';
import { BusinessTripExpenseSharesProvider } from '../providers/business-trips-expense-shares.provider.js';
import { BusinessTripAccommodationsExpensesProvider } from '../providers/business-trips-expenses-accommodations.provider.js';
import { BusinessTripCarRentalExpensesProvider } from '../providers/business-trips-expenses-car-rental.provider.js';
import { BusinessTripFlightsExpensesProvider } from '../providers/business-trips-expenses-flights.provider.js';
import { BusinessTripOtherExpensesProvider } from '../providers/business-trips-expenses-other.provider.js';
import { BusinessTripTravelAndSubsistenceExpensesProvider } from '../providers/business-trips-expenses-travel-and-subsistence.provider.js';
import { BusinessTripExpensesProvider } from '../providers/business-trips-expenses.provider.js';
import { BusinessTripsProvider } from '../providers/business-trips.provider.js';
import type { business_trip_transaction_type } from '../types.js';
import { detailsInWords, type DetailsInWords } from './expense-words.helper.js';
import { splitExpense } from './trip-expense-shares.helper.js';

type TripCategory = business_trip_transaction_type;

/** What is particular to a flight, a hotel bill, a rental and so on, as far as it is known */
export type CategoryDetails = DetailsInWords & {
  /** what a business class ticket would have cost, for a flight in first class */
  businessClassPriceUsd?: number | string | null;
  /** who flew, or slept there */
  attendeeIds: readonly string[];
  /** the day of the expense, which tells the country of a stay on a trip with stops */
  date: TimelessDateString | null;
  /** what it was for, in words */
  title: string | null;
};

/** Adds what the category of a trip expense keeps about it. */
export async function insertCategoryDetails(
  injector: Injector,
  { id, businessTripId }: { id: string; businessTripId: string },
  category: TripCategory,
  details: CategoryDetails,
): Promise<void> {
  const { attendeeIds, date, nights, title } = details;
  switch (category) {
    case 'FLIGHT':
      await injector.get(BusinessTripFlightsExpensesProvider).insertBusinessTripFlightsExpense({
        id,
        class: details.flightClass,
        businessClassPriceUsd: details.businessClassPriceUsd,
        attendeeIds: [...attendeeIds],
      });
      return;
    case 'ACCOMMODATION':
      await injector
        .get(BusinessTripAccommodationsExpensesProvider)
        .insertBusinessTripAccommodationsExpense({
          id,
          country: date
            ? await injector.get(BusinessTripsProvider).getCountryOfDay(businessTripId, date)
            : null,
          nightsCount: nights,
          attendeesStay: nights
            ? attendeeIds.map(attendeeId => ({ attendeeId, nightsCount: nights }))
            : [],
        });
      return;
    case 'TRAVEL_AND_SUBSISTENCE':
      await injector
        .get(BusinessTripTravelAndSubsistenceExpensesProvider)
        .insertBusinessTripTravelAndSubsistenceExpense({ id, expenseType: title });
      return;
    case 'CAR_RENTAL':
      await injector.get(BusinessTripCarRentalExpensesProvider).insertBusinessTripCarRentalExpense({
        id,
        days: details.rentalDays ?? 0,
        isFuelExpense: details.isFuel,
      });
      return;
    case 'OTHER':
      await injector.get(BusinessTripOtherExpensesProvider).insertBusinessTripOtherExpense({
        id,
        deductibleExpense: true,
        description: title,
      });
      return;
  }
}

/** Deletes what the category of a trip expense keeps about it, whichever category it is */
export async function deleteCategoryDetails(
  injector: Injector,
  businessTripExpenseId: string,
): Promise<void> {
  const params = { businessTripExpenseId };
  await injector.get(BusinessTripFlightsExpensesProvider).deleteBusinessTripFlightsExpense(params);
  await injector
    .get(BusinessTripAccommodationsExpensesProvider)
    .deleteBusinessTripAccommodationsExpense(params);
  await injector.get(BusinessTripOtherExpensesProvider).deleteBusinessTripOtherExpense(params);
  await injector
    .get(BusinessTripTravelAndSubsistenceExpensesProvider)
    .deleteBusinessTripTravelAndSubsistenceExpense(params);
  await injector
    .get(BusinessTripCarRentalExpensesProvider)
    .deleteBusinessTripCarRentalExpense(params);
}

/**
 * Moves a trip expense, which has to exist, to another category. Its payment, its transactions and
 * the split a person entered stay as they are. What only the category knows, such as the nights of a
 * stay, starts over from the words of the expense, and a person completes it.
 *
 * Call it inside the `transaction()` scope of `client`: these are several writes.
 */
export async function moveTripExpense(
  injector: Injector,
  id: string,
  category: TripCategory,
  client: PoolClient,
): Promise<void> {
  const expenses = injector.get(BusinessTripExpensesProvider);
  const expense = await expenses.getBusinessTripsExpensesByIdLoader.load(id);
  if (!expense?.business_trip_id) {
    throw new GraphQLError(`Business trip expense with id ${id} not found`);
  }
  if (expense.category === category) {
    return;
  }
  const { business_trip_id: businessTripId, date } = expense;

  const [flight, stay, daily, other, shares, attendees] = await Promise.all([
    injector
      .get(BusinessTripFlightsExpensesProvider)
      .getBusinessTripsFlightsExpensesByIdLoader.load(id),
    injector
      .get(BusinessTripAccommodationsExpensesProvider)
      .getBusinessTripsAccommodationsExpensesByIdLoader.load(id),
    injector
      .get(BusinessTripTravelAndSubsistenceExpensesProvider)
      .getBusinessTripsTravelAndSubsistenceExpensesByIdLoader.load(id),
    injector
      .get(BusinessTripOtherExpensesProvider)
      .getBusinessTripsOtherExpensesByIdLoader.load(id),
    injector.get(BusinessTripExpenseSharesProvider).getSharesByExpenseIdLoader.load(id),
    injector
      .get(BusinessTripAttendeesProvider)
      .getBusinessTripsAttendeesByBusinessTripIdLoader.load(businessTripId),
  ]);
  const portions = splitExpense(
    {
      id,
      employee_business_id: expense.employee_business_id,
      payed_by_employee: expense.payed_by_employee,
      attendees: flight?.attendees,
      attendees_stay: stay?.attendees_stay,
    },
    attendees.map(attendee => attendee.id),
    shares,
  );
  const imported = await retypeImportedExpense(injector, id, category, client);
  const title = imported?.title ?? daily?.expense_type ?? other?.description ?? null;
  const words = imported?.words ?? [title];

  await deleteCategoryDetails(injector, id);
  await expenses.updateBusinessTripExpense({ businessTripExpenseId: id, category });
  await insertCategoryDetails(injector, { id, businessTripId }, category, {
    ...detailsInWords(category, words),
    attendeeIds: [...portions.keys()],
    date,
    title,
  });
}
