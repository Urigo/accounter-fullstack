import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " All business trips of the current business. No filter, no pagination and no guaranteed order. Dates, attendees, categorized expenses and the tax summary are computed per trip, so select only the fields that are needed. "
    allBusinessTrips: [BusinessTrip!]! @requiresAuth
    " One business trip by id; null when no trip has that id. "
    businessTrip(id: UUID!): BusinessTrip @requiresAuth
    " Excel file (.xlsx), in Hebrew, of the report of one traveller's trip abroad (Hebrew: דו״ח נסיעה לחו״ל), as an Israeli accountant files it. Sheets: the report, with who travelled, where and why, the stops, and each kind of cost against its tax ceiling; the expenses behind it; and the ceilings that were used. For the figures themselves use BusinessTripAttendee.summary. Fails when the person is not a traveller of the trip. "
    businessTripTravellerReportXlsx(
      businessTripId: UUID!
      " the traveller: the id of one of the trip's attendees "
      attendeeId: UUID!
    ): ReportXlsxFile! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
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
    " destination city, free text "
    destinationCity: String
    " BUSINESS (default) or WELFARE, a company event for the employees "
    kind: BusinessTripKind
  }

  " the changes updateBusinessTrip makes. A field that is omitted or null keeps its value; an empty text clears the city or the purpose "
  input UpdateBusinessTripInput {
    " the trip to edit "
    id: UUID!
    " new trip name; not empty and not used by another trip "
    name: String
    " destination country as a 3-letter country code (ISO 3166-1 alpha-3, e.g. USA), as listed by allCountries "
    destinationCode: String
    " free-text purpose of the trip "
    tripPurpose: String
    " destination city, free text "
    destinationCity: String
    " BUSINESS, or WELFARE for a company event for the employees "
    kind: BusinessTripKind
    " the places of a trip to more than one; replaces the whole list, and an empty list clears it "
    stops: [BusinessTripStopInput!]
  }

  " a place a business trip stopped in "
  input BusinessTripStopInput {
    " country as a 3-letter country code (ISO 3166-1 alpha-3, e.g. USA), as listed by allCountries "
    countryCode: String!
    " city, free text "
    city: String
    " first day there (YYYY-MM-DD) "
    fromDate: TimelessDate!
    " last day there (YYYY-MM-DD) "
    toDate: TimelessDate!
    " how many of these days were business days; omitted counts them all "
    businessDays: Int
  }

  " whether a trip counts as a business trip for tax "
  enum BusinessTripKind {
    " a business trip: its expenses are measured against the statutory ceilings "
    BUSINESS
    " a company event for the employees, such as a retreat (Hebrew: נופש חברה). It is not a business trip in tax terms, so its cost is added up and measured against no ceiling "
    WELFARE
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
    " the business that sent the travellers "
    owner: Business!
    " earliest attendee arrival date to latest attendee departure date; null until at least one arrival and one departure date are set on the attendees "
    dates: DateRange
    " destination country; null when not set "
    destination: Country
    " destination city, free text; null when not set "
    destinationCity: String
    " whether this is a business trip for tax, or a company event for the employees "
    kind: BusinessTripKind!
    " the places of a trip to more than one, by date; empty for a trip to one place. The days spent in each decide how much of the trip has the increased ceilings "
    stops: [BusinessTripStop!]!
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

  " a place a business trip stopped in "
  type BusinessTripStop {
    id: UUID!
    country: Country!
    " city, free text "
    city: String
    " first day there "
    fromDate: TimelessDate!
    " last day there "
    toDate: TimelessDate!
    " how many of these days were business days; null counts them all "
    businessDays: Int
  }

  " tax summary of a business trip, or of one traveller's part of it: expense totals per category, the deductible part and the statutory ceiling. Needs attendees with arrival and departure dates "
  type BusinessTripSummary {
    " not populated: always null. Use excessExpenditure of the TOTAL row "
    excessExpenditure: FinancialAmount
    " not populated: always null "
    excessTax: Float
    " one row per expense category plus a TOTAL row; empty when the summary could not be computed (see errors) "
    rows: [BusinessTripSummaryRow!]!
    " problems that prevented or limited the computation, e.g. attendees or dates not set, a flight without a class, accommodation nights that do not add up. Null when there are none "
    errors: [String!]
    " what a US dollar was worth in the local currency on the day the trip ended, the rate the ceilings are shown with; null when that day has no rate "
    usdRate: Float
    " by how much the destination raises the ceilings of lodging and subsistence: 0.25 in the countries the regulation lists, 0 elsewhere, and between the two when only part of the business days were spent in one of them. Null when the summary could not be computed "
    ceilingIncrease: Float
  }

  " one expense category of a business trip summary. Expense amounts are negative (money spent). The local currency is the business's own, ILS for most "
  type BusinessTripSummaryRow {
    type: BusinessTripSummaryCategories!
    " what the ceiling of the category was counted for: nights of lodging, business days for subsistence, days of car rental. Null for flights, other expenses and the total "
    quantity: Float
    " total expenses of the category in USD "
    totalForeignCurrency: FinancialAmount!
    " total expenses of the category in the local currency "
    totalLocalCurrency: FinancialAmount
    " tax-deductible part of the total, in USD: the total capped at the ceiling "
    taxableForeignCurrency: FinancialAmount!
    " tax-deductible part of the total, in the local currency "
    taxableLocalCurrency: FinancialAmount
    " statutory deductible ceiling for the category, in USD. The ceilings are set in dollars. For flights and other expenses, which have no ceiling, it is the deductible part itself "
    maxTaxableForeignCurrency: FinancialAmount!
    " the ceiling in the local currency, at the exchange rate of the day the trip ended; 0 when that day has no rate "
    maxTaxableLocalCurrency: FinancialAmount
    " non-deductible excess (Hebrew: הוצאות עודפות): the part of the total above the deductible amount, as a positive amount in the local currency (0 when within the ceiling) "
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
