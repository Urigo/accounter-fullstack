import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " All business trips of the current business. No filter, no pagination and no guaranteed order. Dates, attendees, categorized expenses and the tax summary are computed per trip, so select only the fields that are needed. "
    allBusinessTrips: [BusinessTrip!]! @requiresAuth
    " One business trip by id; null when no trip has that id. "
    businessTrip(id: UUID!): BusinessTrip @requiresAuth
  }

  extend type Mutation {
    " Link a charge to a business trip, which makes it a business trip charge, or move it to another trip (a charge belongs to at most one trip). Returns the charge. Prefer updateCharge with businessTripID (the all-zero UUID unlinks): this mutation does not reset the charge's accountant approval, and without businessTripId it removes the link and then fails with an error instead of returning the charge. "
    updateChargeBusinessTrip(
      " the charge to link "
      chargeId: UUID!
      " the trip to link the charge to; omitted or null removes the charge's trip link "
      businessTripId: UUID
    ): Charge @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Create a business trip and return its id. The trip has no dates of its own: add attendees with insertBusinessTripAttendee, and the trip dates are taken from their arrival and departure dates. Link charges to the trip with updateCharge (businessTripID). "
    insertBusinessTrip(fields: InsertBusinessTripInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Edit a business trip: rename it, or change its destination or purpose. Returns its id. Its dates come from its attendees: change them with updateBusinessTripAttendee "
    updateBusinessTrip(fields: UpdateBusinessTripInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " the input for creating a business trip "
  input InsertBusinessTripInput {
    " trip name; required, non-empty and not used by another trip "
    name: String!
    " ignored: trip dates are derived from the attendees' arrival and departure dates "
    fromDate: TimelessDate
    " ignored: trip dates are derived from the attendees' arrival and departure dates "
    toDate: TimelessDate
    " destination country as a 3-letter country code (ISO 3166-1 alpha-3, e.g. USA), as listed by allCountries. The tax summary uses it to pick the deductible expense ceilings "
    destinationCode: String
    " free-text purpose of the trip "
    tripPurpose: String
  }

  " the changes updateBusinessTrip makes. A field that is omitted or null keeps its value "
  input UpdateBusinessTripInput {
    " the trip to edit "
    id: UUID!
    " new trip name; not empty and not used by another trip "
    name: String
    " destination country as a 3-letter country code (ISO 3166-1 alpha-3, e.g. USA), as listed by allCountries "
    destinationCode: String
    " free-text purpose of the trip "
    tripPurpose: String
  }

  extend type BusinessTripCharge {
    " the business trip this charge is linked to "
    businessTrip: BusinessTrip
  }

  extend input ChargeFilter {
    " ignored by the charges filter; use byBusinessTrips to get the charges of a business trip "
    businessTrip: UUID
      @deprecated(reason: "Ignored by the charges filter. Use byBusinessTrips: [id]")
  }

  " A business trip abroad: its attendees, the charges linked to it, and its expenses categorized as flights, accommodation, travel and subsistence, car rental or other, measured against the statutory deductible ceilings. "
  type BusinessTrip {
    id: UUID!
    name: String!
    " earliest attendee arrival date to latest attendee departure date; null until at least one arrival and one departure date are set on the attendees "
    dates: DateRange
    " destination country; null when not set "
    destination: Country
    " free-text purpose of the trip "
    purpose: String
    " the people who travelled, each with arrival and departure dates "
    attendees: [BusinessTripAttendee!]!
    flightExpenses: [BusinessTripFlightExpense!]!
    accommodationExpenses: [BusinessTripAccommodationExpense!]!
    travelAndSubsistenceExpenses: [BusinessTripTravelAndSubsistenceExpense!]!
    " expenses that fit no other category "
    otherExpenses: [BusinessTripOtherExpense!]!
    carRentalExpenses: [BusinessTripCarRentalExpense!]!
    " totals per expense category against the deductible ceilings; computed on every read "
    summary: BusinessTripSummary!
    " bank and card transactions of the charges linked to this trip that are not, or not fully, matched to trip expenses. Categorize them with categorizeBusinessTripExpense or categorizeIntoExistingBusinessTripExpense "
    uncategorizedTransactions: [UncategorizedTransaction]!
  }

  " tax summary of a business trip: expense totals per category, the deductible part and the statutory ceiling. Needs attendees with arrival and departure dates "
  type BusinessTripSummary {
    " not populated: always null. Use excessExpenditure of the TOTAL row "
    excessExpenditure: FinancialAmount
    " not populated: always null "
    excessTax: Float
    " one row per expense category plus a TOTAL row; empty when the summary could not be computed (see errors) "
    rows: [BusinessTripSummaryRow!]!
    " problems that prevented or limited the computation, e.g. attendees or dates not set, a flight without a class, accommodation nights that do not add up. Null when there are none "
    errors: [String!]
  }

  " one expense category of a business trip summary. Expense amounts are negative (money spent) "
  type BusinessTripSummaryRow {
    type: BusinessTripSummaryCategories!
    " total expenses of the category in USD "
    totalForeignCurrency: FinancialAmount!
    " total expenses of the category in ILS "
    totalLocalCurrency: FinancialAmount
    " tax-deductible part of the total, in USD: the total capped at the ceiling "
    taxableForeignCurrency: FinancialAmount!
    " tax-deductible part of the total, in ILS "
    taxableLocalCurrency: FinancialAmount
    " statutory deductible ceiling for the category, in USD. Not computed for the TOTAL row (0) "
    maxTaxableForeignCurrency: FinancialAmount!
    " not computed for accommodation, travel and subsistence, car rental and TOTAL rows (0 there); use maxTaxableForeignCurrency "
    maxTaxableLocalCurrency: FinancialAmount
    " non-deductible excess: the part of the total above the deductible amount, as a positive ILS amount (0 when within the ceiling) "
    excessExpenditure: FinancialAmount
  }

  " row type of a business trip summary: an expense category or the total "
  enum BusinessTripSummaryCategories {
    ACCOMMODATION
    FLIGHT
    TRAVEL_AND_SUBSISTENCE
    CAR_RENTAL
    OTHER
    " sum of the category rows "
    TOTAL
  }

  " a bank or card transaction of a trip charge that is not (fully) categorized into business trip expenses "
  type UncategorizedTransaction {
    transaction: Transaction!
    " sum of the amounts already matched to trip expenses, in the transaction's currency "
    categorizedAmount: FinancialAmount!
    " why the transaction counts as uncategorized, e.g. not part of a trip expense, or matched amounts that do not add up to the transaction amount "
    errors: [String!]!
  }
`;
