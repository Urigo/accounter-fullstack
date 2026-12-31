import { GraphQLError } from 'graphql';
import { Injector } from 'graphql-modules';
import type { BusinessTripAttendeeStayInput } from '../../../__generated__/types.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { EmployeeExpensesProvider } from '../../employee-expenses/providers/employee-expenses.provider.js';
import { IGetBusinessesByIdsResult } from '../../financial-entities/types.js';
import { BusinessTripAttendeesProvider } from '../providers/business-trips-attendees.provider.js';
import { BusinessTripExpenseSharesProvider } from '../providers/business-trips-expense-shares.provider.js';
import { BusinessTripAccommodationsExpensesProvider } from '../providers/business-trips-expenses-accommodations.provider.js';
import { BusinessTripFlightsExpensesProvider } from '../providers/business-trips-expenses-flights.provider.js';
import { BusinessTripExpensesProvider } from '../providers/business-trips-expenses.provider.js';
import { BusinessTripsProvider } from '../providers/business-trips.provider.js';
import type { BusinessTripsModule, IGetBusinessTripsExpensesByIdsResult } from '../types.js';
import { businessTripAttendeeSummary } from './business-trip-summary.resolver.js';
import { getExpenseShares } from './common.js';

function checkedPrivateDays(privateDays: number | null | undefined) {
  if (privateDays != null && privateDays < 0) {
    throw new GraphQLError('Private days cannot be negative');
  }
  return privateDays;
}

/** The expense with who flew or slept there, which is what its usual split goes by */
async function expenseWithDetails(
  injector: Injector,
  expense: IGetBusinessTripsExpensesByIdsResult,
  expenseId: string,
) {
  const details =
    expense.category === 'FLIGHT'
      ? await injector
          .get(BusinessTripFlightsExpensesProvider)
          .getBusinessTripsFlightsExpensesByIdLoader.load(expenseId)
      : expense.category === 'ACCOMMODATION'
        ? await injector
            .get(BusinessTripAccommodationsExpensesProvider)
            .getBusinessTripsAccommodationsExpensesByIdLoader.load(expenseId)
        : undefined;
  return details ?? { ...expense, id: expenseId };
}

export const businessTripAttendeesResolvers: BusinessTripsModule.Resolvers = {
  Mutation: {
    insertBusinessTripAttendee: async (_, { fields }, { injector }) => {
      return injector
        .get(BusinessTripAttendeesProvider)
        .addBusinessTripAttendees({
          businessId: fields.attendeeId,
          businessTripId: fields.businessTripId,
          arrival: fields.arrivalDate,
          departure: fields.departureDate,
          privateDays: checkedPrivateDays(fields.privateDays),
          travelNumber: fields.travelNumber,
          jobTitle: fields.jobTitle,
        })
        .then(res => res[0].attendee_business_id);
    },
    updateBusinessTripAttendee: async (_, { fields }, { injector }) => {
      return injector
        .get(BusinessTripAttendeesProvider)
        .updateBusinessTripAttendee({
          attendeeBusinessId: fields.attendeeId,
          businessTripId: fields.businessTripId,
          arrival: fields.arrivalDate,
          departure: fields.departureDate,
          privateDays: checkedPrivateDays(fields.privateDays),
          travelNumber: fields.travelNumber,
          jobTitle: fields.jobTitle,
        })
        .then(res => res[0].attendee_business_id);
    },
    deleteBusinessTripAttendee: async (_, { fields }, { injector }) => {
      const { attendeeId, businessTripId } = fields;
      return injector.get(TenantAwareDBClient).transaction(async client => {
        // Removed before the expenses are read: an approval that began before holds the row until
        // it is booked (`assertStillTravels`), and one that begins now waits for this to end.
        const [removed] = await injector
          .get(BusinessTripAttendeesProvider)
          .removeBusinessTripAttendees({ businessId: attendeeId, businessTripId });
        if (!removed) {
          throw new GraphQLError('This person does not travel on the trip', {
            extensions: { code: 'NOT_FOUND' },
          });
        }
        const booked = await injector.get(EmployeeExpensesProvider).getExpenses(
          removed.owner_id,
          {
            employeeIds: [attendeeId],
            businessTripIds: [businessTripId],
            statuses: ['APPROVED', 'PAID'],
          },
          client,
        );
        if (booked.length > 0) {
          throw new GraphQLError(
            `${booked[0].employee_name} has approved expenses on this trip, so they cannot be taken off it: take back the approval of the expenses first`,
            { extensions: { code: 'EMPLOYEE_EXPENSE_IN_USE' } },
          );
        }
        return true;
      });
    },
    splitBusinessTripExpense: async (_, { expenseId, shares }, { injector }) => {
      const expense = await injector
        .get(BusinessTripExpensesProvider)
        .getBusinessTripsExpensesByIdLoader.load(expenseId);
      if (!expense?.business_trip_id) {
        throw new GraphQLError(`Business trip expense with id ${expenseId} not found`);
      }
      const attendees = await injector
        .get(BusinessTripAttendeesProvider)
        .getBusinessTripsAttendeesByBusinessTripIdLoader.load(expense.business_trip_id);
      const attendeeIds = new Set(attendees.map(({ id }) => id));
      if (shares.some(({ attendeeId }) => !attendeeIds.has(attendeeId))) {
        throw new GraphQLError('A trip expense can only be split between travellers of the trip');
      }
      if (new Set(shares.map(({ attendeeId }) => attendeeId)).size !== shares.length) {
        throw new GraphQLError('A traveller can appear only once in the split of a trip expense');
      }
      if (shares.some(({ weight }) => !(weight > 0))) {
        throw new GraphQLError('The weight of every traveller in a split must be above 0');
      }
      await injector.get(BusinessTripExpenseSharesProvider).setShares(expenseId, [...shares]);
      return getExpenseShares(injector, await expenseWithDetails(injector, expense, expenseId));
    },
  },
  BusinessTripAttendee: {
    id: dbBusinessTripAttendee => dbBusinessTripAttendee.id,
    name: dbBusinessTripAttendee => dbBusinessTripAttendee.name,
    business: dbBusinessTripAttendee =>
      dbBusinessTripAttendee as unknown as IGetBusinessesByIdsResult, // TODO: temporary type casting, should be fixed later
    arrivalDate: dbBusinessTripAttendee => dbBusinessTripAttendee.arrival,
    departureDate: dbBusinessTripAttendee => dbBusinessTripAttendee.departure,
    privateDays: dbBusinessTripAttendee => dbBusinessTripAttendee.private_days,
    travelNumber: dbBusinessTripAttendee => dbBusinessTripAttendee.travel_number,
    jobTitle: dbBusinessTripAttendee => dbBusinessTripAttendee.job_title,
    summary: async (dbBusinessTripAttendee, _, { injector }) => {
      const trip = await injector
        .get(BusinessTripsProvider)
        .getBusinessTripsByIdLoader.load(dbBusinessTripAttendee.business_trip_id);
      if (!trip) {
        throw new GraphQLError(
          `Business trip with id ${dbBusinessTripAttendee.business_trip_id} not found`,
        );
      }
      return businessTripAttendeeSummary(injector, trip, dbBusinessTripAttendee.id);
    },
    flights: async (dbBusinessTripAttendee, _, { injector }) =>
      injector
        .get(BusinessTripFlightsExpensesProvider)
        .getBusinessTripsFlightsExpensesByBusinessTripIdLoader.load(
          dbBusinessTripAttendee.business_trip_id,
        )
        .then(res => res.filter(expense => expense.attendees.includes(dbBusinessTripAttendee.id))),
    accommodations: async (dbBusinessTripAttendee, _, { injector }) =>
      injector
        .get(BusinessTripAccommodationsExpensesProvider)
        .getBusinessTripsAccommodationsExpensesByBusinessTripIdLoader.load(
          dbBusinessTripAttendee.business_trip_id,
        )
        .then(res => {
          return res.filter(expense =>
            expense.attendees_stay
              .values()
              .some(
                stay =>
                  (stay as BusinessTripAttendeeStayInput).attendeeId === dbBusinessTripAttendee.id,
              ),
          );
        }),
  },
};
