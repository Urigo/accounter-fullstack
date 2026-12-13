import { gql } from 'graphql-modules';

export default gql`
  extend type Mutation {
    " Add an attendee to a business trip, identified by the business (financial entity) of the person who travelled, with optional arrival and departure dates. Returns the attendee's business id. Fails when that business is already an attendee of the trip. "
    insertBusinessTripAttendee(fields: InsertBusinessTripAttendeeInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Set the arrival and departure dates of a trip attendee. Returns the attendee's business id. A date that is omitted or null keeps its current value, so a date cannot be cleared. Fails when the business is not an attendee of the trip. "
    updateBusinessTripAttendee(fields: BusinessTripAttendeeUpdateInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Remove an attendee from a business trip. Returns true. Flight and accommodation expenses that list the attendee are not changed. Fails when the business is not an attendee of the trip. "
    deleteBusinessTripAttendee(fields: DeleteBusinessTripAttendeeInput!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
  }

  " the input for adding an attendee to a business trip "
  input InsertBusinessTripAttendeeInput {
    businessTripId: UUID!
    " id of the business (financial entity) of the person who travelled "
    attendeeId: UUID!
    " day the attendee arrived (YYYY-MM-DD). The earliest arrival is the trip start date "
    arrivalDate: TimelessDate
    " day the attendee left (YYYY-MM-DD). The latest departure is the trip end date "
    departureDate: TimelessDate
  }

  " the input for updating a business trip attendee "
  input BusinessTripAttendeeUpdateInput {
    businessTripId: UUID!
    " business id of the attendee, as returned by BusinessTripAttendee.id "
    attendeeId: UUID!
    " new arrival date (YYYY-MM-DD); omitted or null keeps the current one "
    arrivalDate: TimelessDate
    " new departure date (YYYY-MM-DD); omitted or null keeps the current one "
    departureDate: TimelessDate
  }

  " the input for removing a business trip attendee "
  input DeleteBusinessTripAttendeeInput {
    businessTripId: UUID!
    " business id of the attendee, as returned by BusinessTripAttendee.id "
    attendeeId: UUID!
  }

  " a person who took part in a business trip, identified by their business (financial entity) "
  type BusinessTripAttendee {
    " id of the attendee's business; use it as attendeeId "
    id: UUID!
    " name of the attendee's business "
    name: String!
    " the attendee's business "
    business: Business
    " day the attendee arrived (YYYY-MM-DD) "
    arrivalDate: TimelessDate
    " day the attendee left (YYYY-MM-DD) "
    departureDate: TimelessDate
    " flight expenses of this trip that list the attendee "
    flights: [BusinessTripFlightExpense!]!
    " accommodation expenses of this trip in which the attendee stayed "
    accommodations: [BusinessTripAccommodationExpense!]!
  }
`;
