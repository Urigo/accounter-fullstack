import { gql } from 'graphql-modules';

export default gql`
  extend type Mutation {
    " Add an attendee to a business trip, identified by the business (financial entity) of the person who travelled, with optional arrival and departure dates. Returns the attendee's business id. Fails when that business is already an attendee of the trip. "
    insertBusinessTripAttendee(fields: InsertBusinessTripAttendeeInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Set the arrival and departure dates of a trip attendee, their private days, travel number or job title. Returns the attendee's business id. A field that is omitted or null keeps its current value, so a date cannot be cleared; an empty text clears the travel number or the job title. Fails when the business is not an attendee of the trip. "
    updateBusinessTripAttendee(fields: BusinessTripAttendeeUpdateInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Remove an attendee from a business trip. Returns true. Flight and accommodation expenses that list the attendee are not changed. Fails when the business is not an attendee of the trip. "
    deleteBusinessTripAttendee(fields: DeleteBusinessTripAttendeeInput!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Split a trip expense that covers several travellers between them, for example one hotel or restaurant bill for two people. Replaces the split entered before; an empty list goes back to the usual split: who flew or slept there, otherwise who paid it, otherwise everyone equally. Returns the parts. "
    splitBusinessTripExpense(
      " the trip expense to split "
      expenseId: UUID!
      " the travellers who carry the expense and the weight of each "
      shares: [BusinessTripExpenseShareInput!]!
    ): [BusinessTripExpenseShare!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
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
    " days of the trip added for private reasons; they raise no tax ceiling. 0 when omitted "
    privateDays: Int
    " the number of this person's trip in the books, for example the name of its Travel Record in NetSuite "
    travelNumber: String
    " the person's role in the company, as the report of a trip abroad states it "
    jobTitle: String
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
    " days of the trip added for private reasons; they raise no tax ceiling "
    privateDays: Int
    " the number of this person's trip in the books, for example the name of its Travel Record in NetSuite "
    travelNumber: String
    " the person's role in the company, as the report of a trip abroad states it "
    jobTitle: String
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
    " days of the trip added for private reasons; they raise no tax ceiling "
    privateDays: Int!
    " the number of this person's trip in the books, for example the name of its Travel Record in NetSuite; null when it has none "
    travelNumber: String
    " the person's role in the company, as the report of a trip abroad states it "
    jobTitle: String
    " this person's part of the trip's cost, measured against the ceilings of their own days and nights. The TOTAL row is what the trip cost for them. On a trip of several people the excess of all of them can be higher than the excess in the trip's own summary, which measures subsistence and car rental for everyone together "
    summary: BusinessTripSummary!
  }

  " the part of a trip expense that one of the travellers carries "
  type BusinessTripExpenseShare {
    attendee: BusinessTripAttendee!
    " the traveller's part of the expense, from 0 to 1; the parts of an expense add up to 1 "
    portion: Float!
  }

  " one traveller's part of a trip expense "
  input BusinessTripExpenseShareInput {
    " business id of the attendee, as returned by BusinessTripAttendee.id "
    attendeeId: UUID!
    " relative weight, above 0: 1 and 1 split the expense in half, 2 and 1 in two thirds and one third. Amounts and percentages work as weights too "
    weight: Float!
  }
`;
