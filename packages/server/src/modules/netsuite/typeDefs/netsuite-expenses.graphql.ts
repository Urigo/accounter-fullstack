import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    "The NetSuite expense reports and journal entries that hold employee expenses, newest first, with how far each one got: sent, approved, still open, paid. Both those Accounter sent and those that were entered in NetSuite. What NetSuite says is as of the last refreshNetSuiteDocuments"
    netSuiteDocuments(filters: NetSuiteDocumentsFilter): [NetSuiteDocument!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    "Send approved employee expenses to NetSuite, as expense reports or journal entries by the NetSuite settings: one for each employee and trip, with a line for every expense, and one for what an employee spent in the office. The trip goes with them as a Travel Record. Each document comes back with whether NetSuite took it, and one that failed can be sent again. A long list is sent in parts: send the documents that come back PENDING with resendNetSuiteDocument"
    sendExpensesToNetSuite(
      expenseIds: [UUID!]!
      "The date of the documents (YYYY-MM-DD); the day of each one's last expense by default"
      date: TimelessDate
    ): [NetSuiteDocument!]! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Move the part of a business trip above the tax ceilings (Hebrew: הוצאות עודפות) to its own account in NetSuite, with one journal entry for each traveller. Doing it again after the trip changed updates the same entries. Returns the entries; none when nothing is above the ceilings. A trip of many people is sent in parts: send the entries that come back PENDING with resendNetSuiteDocument"
    sendExcessExpensesToNetSuite(businessTripId: UUID!): [NetSuiteDocument!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Charge what a business trip cost to another company of the group, which is another subsidiary of the same NetSuite account (Hebrew: חיוב חברה קשורה). One journal entry between the two companies for each traveller takes everything NetSuite has on the trip out of the books of this business and puts it in the other company's, on the same accounts, and that company then owes this one. Doing it again after the trip changed updates the same entries, also for a different company. Returns the entries; none for a traveller whose trip has no costs in NetSuite yet. It is a journal entry, not an invoice. A trip of many people is sent in parts: send the entries that come back PENDING with resendNetSuiteDocument"
    chargeBusinessTripToCompany(
      businessTripId: UUID!
      "The NetSuite id of the company: one of NetSuiteSettings.groupCompanies, with both of its accounts chosen"
      subsidiaryId: ID!
      "Only these travellers; everyone on the trip by default"
      employeeIds: [UUID!]
    ): [NetSuiteDocument!]! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Send a document that Accounter made to NetSuite again, after what stopped it was fixed or after its trip or tax codes changed. It updates the same record there and never makes a second one"
    resendNetSuiteDocument(id: UUID!): NetSuiteDocument!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Ask NetSuite how far the unpaid documents got. Expenses of a document that was paid there become paid here. A document Accounter sent that was deleted there is forgotten, and its expenses can be sent again"
    refreshNetSuiteDocuments: NetSuiteDocumentsRefresh!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Forget a document that is not in NetSuite: one that could not be sent, whose expenses can then be sent again, or one that was deleted there, whose expenses are deleted here with what was booked for them. Refused while NetSuite still has it"
    removeNetSuiteDocument(id: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Choose the NetSuite tax code of expenses, in place of the one their type has; leave taxCodeId out to go back to that one. Refused once the expense is in NetSuite"
    setExpenseTaxCode(expenseIds: [UUID!]!, taxCodeId: ID): [EmployeeExpense!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Bring what was entered in NetSuite within a range of dates into Accounter. Travel Records become business trips. Lines of approved expense reports, and of journal entries that owe an employee, become approved employee expenses, booked with an invoice from the employee. What the company paid for a trip (bills, credits, corporate cards) becomes a cost of the trip, unless the trip already has the bank or card transaction. The class of a flight, the nights of a hotel and the days of a rented car are read from the text of a line, and the nights of the only hotel of a trip also from its dates: check them on the trip, since they decide its tax ceilings. Running it again adds only what is new. Nothing changes in NetSuite"
    importNetSuiteExpenses(
      "First date to bring in (YYYY-MM-DD)"
      fromDate: TimelessDate!
      "Last date to bring in (YYYY-MM-DD). The range is at most 366 days"
      toDate: TimelessDate!
    ): NetSuiteImportResult! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  "A NetSuite expense report or journal entry that holds employee expenses"
  type NetSuiteDocument {
    id: UUID!
    recordType: NetSuiteDocumentRecord!
    purpose: NetSuiteDocumentPurpose!
    "Where it was made"
    source: EmployeeExpenseSource!
    employeeId: UUID!
    employeeName: String!
    "Null for expenses in the office, and for a NetSuite document with expenses of several trips"
    businessTripId: UUID
    businessTripName: String
    "The number NetSuite gave it"
    number: String
    memo: String
    date: TimelessDate!
    "The day it is to be paid"
    dueDate: TimelessDate
    "The company of the group that an entry charges a trip to, by its NetSuite id; null for any other document"
    chargedCompanyId: ID
    chargedCompanyName: String
    "What it owes the employee, or what an entry moves; null until it is known"
    total: FinancialAmount
    "What is still owed; null until it is known"
    open: FinancialAmount
    syncState: NetSuiteSyncState!
    "Why it is not in NetSuite; null unless something went wrong"
    error: String
    "What to look at although NetSuite has it, such as a number that its form did not keep. Null when there is nothing"
    warning: String
    "NetSuite's own status, e.g. Approved by Accounting"
    netSuiteStatus: String
    "The day NetSuite paid it in full"
    paidAt: TimelessDate
    "The record in NetSuite, to open in a browser; null until it is there"
    netSuiteUrl: URL
    "The expenses in it, oldest first; none for an entry that only moves what a trip cost"
    expenses: [EmployeeExpense!]!
  }

  "What a NetSuite document is for"
  enum NetSuiteDocumentPurpose {
    "what an employee spent and is paid back"
    EXPENSES
    "the part of a traveller's trip above the tax ceilings, moved to its own account"
    EXCESS
    "what a traveller's trip cost, charged to another company of the group"
    RECHARGE
  }

  "What a document is in NetSuite"
  enum NetSuiteDocumentRecord {
    EXPENSE_REPORT
    JOURNAL_ENTRY
    "a journal entry between two companies of the group"
    INTERCOMPANY_ENTRY
  }

  "Whether a document is in NetSuite"
  enum NetSuiteSyncState {
    "it is on its way, or was interrupted: send it again"
    PENDING
    SYNCED
    "something went wrong, and error says what"
    FAILED
  }

  "Which NetSuite documents to list. Every field that is set narrows the list"
  input NetSuiteDocumentsFilter {
    employeeId: UUID
    businessTripId: UUID
    purpose: NetSuiteDocumentPurpose
    "dated on this day or later (YYYY-MM-DD)"
    fromDate: TimelessDate
    "dated on this day or earlier (YYYY-MM-DD)"
    toDate: TimelessDate
    "true for those that still need something only: not paid yet, or not in NetSuite yet"
    openOnly: Boolean
  }

  "What refreshNetSuiteDocuments found"
  type NetSuiteDocumentsRefresh {
    "documents whose status was read"
    updated: Int!
    "of those, how many are now paid"
    paid: Int!
    "documents that are no longer in NetSuite"
    gone: Int!
  }

  "What an import from NetSuite brought into Accounter"
  type NetSuiteImportResult {
    "An id for this run; it is not stored"
    id: ID!
    "The business trips the lines went to, new and existing"
    businessTripIds: [UUID!]!
    businessTripsCreated: Int!
    "People added for NetSuite employees that nobody here matched"
    employeesCreated: Int!
    "Lines that became employee expenses"
    expensesCreated: Int!
    "Lines that became costs the company paid for a trip"
    companyCostsCreated: Int!
    "Lines that were left out, each with the reason. Those brought in before are not listed"
    skippedLines: [NetSuiteSkippedLine!]!
  }

  "A line of a NetSuite document that an import left out"
  type NetSuiteSkippedLine {
    "The document's internal id and the line number, e.g. 9001:1"
    id: ID!
    "The document's number, as NetSuite shows it"
    documentNumber: String
    line: Int!
    reason: NetSuiteSkipReason!
    "More about the reason, such as the status or the currency; null when there is nothing to add"
    detail: String
  }

  "Why an import left a line out"
  enum NetSuiteSkipReason {
    "the expense report is not approved by accounting yet"
    NOT_APPROVED
    "the line has no date"
    NO_DATE
    "Accounter does not keep this currency"
    UNSUPPORTED_CURRENCY
    "the amount of the line is 0"
    NO_AMOUNT
    "the company paid it and it belongs to no trip"
    COMPANY_PAID_OUTSIDE_A_TRIP
    "the journal entry owes several employees and does not say whose the line is"
    SEVERAL_EMPLOYEES
    "the Travel Record has no employee, or the trip could not be opened"
    NO_TRAVELLER
    "the trip already has the bank or card transaction that paid it"
    IN_BANK_ALREADY
    "it was booked as excess expenses already, so it is not measured against the tax ceilings again"
    EXCESS_ALREADY
    "the books are closed up to a later date"
    BOOKS_CLOSED
    "the business has no tax category for business trips yet"
    TRIP_TAX_CATEGORY_MISSING
    "something went wrong; the detail says what when a person can fix it"
    FAILED
  }

  "How NetSuite books an employee expense"
  type NetSuiteExpenseBooking {
    "The name of the NetSuite expense category; null when only an account was chosen for the type"
    category: String
    accountNumber: String
    accountName: String
    "The tax code that is sent; null when NetSuite takes the one of the category"
    taxCodeId: ID
    taxCode: String
  }

  extend type EmployeeExpense {
    "The NetSuite tax code chosen for this expense; null when the one of its type is used"
    netSuiteTaxCodeId: ID @requiresAnyRole(roles: ["business_owner", "accountant"])
    "How NetSuite books the expense: the category, the account with its number, and the tax code, from the NetSuite settings of its type. Null when no NetSuite account is connected, or when its type has no category or account there yet"
    netSuiteBooking: NetSuiteExpenseBooking
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "The NetSuite expense report or journal entry the expense is in; null until it is sent"
    netSuiteDocument: NetSuiteDocument @requiresAnyRole(roles: ["business_owner", "accountant"])
  }
`;
