import { GraphQLError } from 'graphql';
import type { BusinessTripAttendeeStayInput } from '../../../__generated__/types.js';
import { IGetBusinessesByIdsResult } from '../../financial-entities/types.js';
import { BusinessTripAttendeesProvider } from '../providers/business-trips-attendees.provider.js';
import { BusinessTripAccommodationsExpensesProvider } from '../providers/business-trips-expenses-accommodations.provider.js';
import { BusinessTripFlightsExpensesProvider } from '../providers/business-trips-expenses-flights.provider.js';
import type { BusinessTripsModule } from '../types.js';

export const businessTripAttendeesResolvers: BusinessTripsModule.Resolvers = {
  Mutation: {
    insertBusinessTripAttendee: async (_, { fields }, { injector }) => {
      const [attendee] = await injector
        .get(BusinessTripAttendeesProvider)
        .addBusinessTripAttendees({
          businessId: fields.attendeeId,
          businessTripId: fields.businessTripId,
          arrival: fields.arrivalDate,
          departure: fields.departureDate,
        });
      if (!attendee) {
        throw new GraphQLError('Attendee is already part of this business trip');
      }
      return attendee.attendee_business_id;
    },
    updateBusinessTripAttendee: async (_, { fields }, { injector }) => {
      const [attendee] = await injector
        .get(BusinessTripAttendeesProvider)
        .updateBusinessTripAttendee({
          attendeeBusinessId: fields.attendeeId,
          businessTripId: fields.businessTripId,
          arrival: fields.arrivalDate,
          departure: fields.departureDate,
        });
      if (!attendee) {
        throw new GraphQLError('Attendee not found on this business trip');
      }
      return attendee.attendee_business_id;
    },
    deleteBusinessTripAttendee: async (_, { fields }, { injector }) => {
      const [attendee] = await injector
        .get(BusinessTripAttendeesProvider)
        .removeBusinessTripAttendees({
          businessId: fields.attendeeId,
          businessTripId: fields.businessTripId,
        });
      if (!attendee) {
        throw new GraphQLError('Attendee not found on this business trip');
      }
      return true;
    },
  },
  BusinessTripAttendee: {
    id: dbBusinessTripAttendee => dbBusinessTripAttendee.id,
    name: dbBusinessTripAttendee => dbBusinessTripAttendee.name,
    business: dbBusinessTripAttendee =>
      dbBusinessTripAttendee as unknown as IGetBusinessesByIdsResult, // TODO: temporary type casting, should be fixed later
    arrivalDate: dbBusinessTripAttendee => dbBusinessTripAttendee.arrival,
    departureDate: dbBusinessTripAttendee => dbBusinessTripAttendee.departure,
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
