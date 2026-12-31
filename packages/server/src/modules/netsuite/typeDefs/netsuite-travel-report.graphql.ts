import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    "What travelling cost by the NetSuite books, read live: every posted cost of a trip (Travel ID) and every expense report, with who spent it, to go through before the excess expenses (Hebrew: הוצאות עודפות) of a year are reported. Costs on accounts that only trips use, but with no trip chosen, are marked"
    netSuiteTravelReport(
      "First date of the report (YYYY-MM-DD)"
      fromDate: TimelessDate!
      "Last date of the report (YYYY-MM-DD). The range is at most 366 days"
      toDate: TimelessDate!
      "false: what was booked within the dates. true: the trips that ended within them, with all they cost, also what was booked before, such as a flight bought the year before"
      wholeTrips: Boolean
    ): NetSuiteTravelReport! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Excel file (.xlsx) of netSuiteTravelReport, to send to an accountant. Sheets: every cost by trip, by event and by employee, with account numbers, a running balance and totals; and the trips with their excess expenses"
    netSuiteTravelReportXlsx(
      "First date of the report (YYYY-MM-DD)"
      fromDate: TimelessDate!
      "Last date of the report (YYYY-MM-DD). The range is at most 366 days"
      toDate: TimelessDate!
      "as in netSuiteTravelReport"
      wholeTrips: Boolean
    ): ReportXlsxFile! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  "What travelling cost by the NetSuite books"
  type NetSuiteTravelReport {
    id: ID!
    fromDate: TimelessDate!
    toDate: TimelessDate!
    "The trips, by the day they started, also those nothing was booked for yet"
    trips: [NetSuiteTravelReportTrip!]!
    "The same trips by what they were for: everybody who went to one conference or company retreat (Hebrew: גיבוש) together"
    events: [NetSuiteTravelReportEvent!]!
    "Every cost, by date"
    lines: [NetSuiteTravelReportLine!]!
  }

  "What one or more employees travelled for, such as a conference or a company retreat. NetSuite has a trip for each of them"
  type NetSuiteTravelReportEvent {
    "The comments of its trips; the Travel ID when nobody wrote any"
    name: String!
    "Its trips: those of one trip in Accounter, and those with the same comments whose dates overlap"
    tripIds: [ID!]!
  }

  "A NetSuite Travel Record: the trip of one employee"
  type NetSuiteTravelReportTrip {
    "The internal id of the Travel Record"
    id: ID!
    "The Travel ID bookkeepers know it by"
    name: String!
    employeeName: String
    "The country and the city"
    destination: String
    fromDate: TimelessDate
    toDate: TimelessDate
    comments: String
    "The trip in Accounter; null until it is sent from there or brought in with importNetSuiteExpenses"
    businessTripId: UUID
    "The traveller in Accounter; null like the trip"
    travellerId: UUID
    "The part of the whole trip above the tax ceilings, by the trip in Accounter. Null when it is not there, or when excessProblem says why it cannot be worked out"
    excess: FinancialAmount
    "What is missing in the trip to work the excess out"
    excessProblem: String
    "The journal entry in NetSuite that moved the excess to its own account; null until sendExcessExpensesToNetSuite made one"
    excessDocument: NetSuiteDocument
    "The journal entry in NetSuite that charged the trip to another company of the group; null until chargeBusinessTripToCompany made one. The trip then costs this business nothing, since the entry takes out all its costs"
    chargeDocument: NetSuiteDocument
    "Whether something was booked for the trip, or moved to another account, since it was charged: charge it again to bring the entry up to date"
    isChargeOutdated: Boolean!
  }

  "A cost in the NetSuite books: a line of a bill, credit, expense report or journal entry"
  type NetSuiteTravelReportLine {
    "The transaction's internal id and the line, e.g. 9001:1"
    id: ID!
    "The internal id of the Travel Record; null for an expense outside a trip"
    tripId: ID
    "Who travelled or spent it; null when NetSuite does not say"
    employeeName: String
    "No trip was chosen, although its account is only used for trips"
    isMissingTrip: Boolean!
    "NetSuite's name of the transaction type, e.g. Expense Report"
    transactionType: String!
    transactionNumber: String
    date: TimelessDate!
    "The vendor or employee on the line"
    entityName: String
    accountNumber: String
    accountName: String!
    memo: String
    "In the currency of the books"
    debit: Float!
    "In the currency of the books"
    credit: Float!
    "The currency of the subsidiary's books"
    booksCurrency: String
    "What was charged, in the currency of the transaction; negative for a credit"
    amount: Float!
    currency: String
    exchangeRate: Float
    subsidiaryName: String
    "The transaction in NetSuite"
    netSuiteUrl: URL!
  }
`;
