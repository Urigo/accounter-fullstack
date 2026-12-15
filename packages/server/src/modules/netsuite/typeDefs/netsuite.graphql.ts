import { gql } from 'graphql-modules';

export default gql`
  "An Oracle NetSuite account, read live through the NetSuite credentials saved for the current business. Only what the integration role may see is returned, limited to the role's subsidiaries"
  type NetSuiteAccount {
    "The NetSuite account ID, the same as accountId"
    id: ID!
    "The NetSuite account ID, e.g. 1234567 or 1234567_SB1 for a sandbox"
    accountId: String!
    "The subsidiaries (legal entities) of the account the integration role may see"
    subsidiaries: [NetSuiteSubsidiary!]!
    "The employees of the account, active and inactive"
    employees: [NetSuiteEmployee!]!
    "The expense categories employees file expenses under, active and inactive"
    expenseCategories: [NetSuiteExpenseCategory!]!
    "Employee expense reports dated within the range, newest first"
    expenseReports(fromDate: TimelessDate!, toDate: TimelessDate!): [NetSuiteExpenseReport!]!
  }

  "A NetSuite subsidiary: a legal entity with its own books"
  type NetSuiteSubsidiary {
    "NetSuite internal id"
    id: ID!
    name: String!
    "ISO country code, e.g. IL"
    countryCode: String
    "The subsidiary's base currency code, e.g. ILS"
    currency: String
    "Whether this is an elimination subsidiary, used only for consolidation"
    isElimination: Boolean!
  }

  "A NetSuite employee"
  type NetSuiteEmployee {
    "NetSuite internal id"
    id: ID!
    "The name NetSuite shows for the employee"
    name: String!
    firstName: String
    lastName: String
    email: String
    "The internal id of the employee's subsidiary"
    subsidiaryId: ID
    isInactive: Boolean!
  }

  "A NetSuite expense category, which decides the account an expense line is posted to"
  type NetSuiteExpenseCategory {
    "NetSuite internal id"
    id: ID!
    name: String!
    description: String
    "The internal id of the expense account the category posts to"
    accountId: ID
    "The name of the expense account the category posts to"
    accountName: String
    isInactive: Boolean!
  }

  "A NetSuite expense report: the expenses an employee files for reimbursement"
  type NetSuiteExpenseReport {
    "NetSuite internal id"
    id: ID!
    "The report number NetSuite shows (tranid)"
    number: String
    date: TimelessDate!
    "The internal id of the employee who filed the report"
    employeeId: ID!
    employeeName: String
    "The internal id of the subsidiary the report is booked in"
    subsidiaryId: ID
    "The report's currency code"
    currency: String
    "The report total, in the report's currency"
    total: Float!
    memo: String
    "The report's status as NetSuite names it, e.g. Approved by Accounting"
    status: String
    "The expense lines of the report"
    lines: [NetSuiteExpenseLine!]!
  }

  "A line of a NetSuite expense report"
  type NetSuiteExpenseLine {
    "The expense report's internal id and the line number, joined by a colon"
    id: ID!
    "The line number within the report"
    line: Int!
    "The date of the expense"
    date: TimelessDate
    "The internal id of the expense category"
    categoryId: ID
    categoryName: String
    "The amount in the line's own currency"
    amount: Float!
    "The line's currency code"
    currency: String
    "The rate from the line's currency to the report's currency"
    exchangeRate: Float
    "The amount in the report's currency"
    reportAmount: Float!
    memo: String
    "Whether a receipt is attached to the line"
    hasReceipt: Boolean!
    "Whether the company paid directly, so the employee is not reimbursed"
    isNonReimbursable: Boolean!
    "Whether the line was paid with a corporate card, so the company paid it rather than the employee"
    isCorporateCard: Boolean!
    "The internal id of the Travel Record the line belongs to (Israeli localization)"
    travelRecordId: ID
    "The internal id of the account the non-deductible part of the line is posted to (Israeli localization)"
    nonDeductibleAccountId: ID
  }

  extend type Query {
    "The Oracle NetSuite account connected to the current business, read live from NetSuite. Fails when no NetSuite credentials are saved"
    netSuiteAccount: NetSuiteAccount!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    "Bring the approved NetSuite expense reports dated within the range into business trips. Each travel line an employee paid becomes an employee-paid trip expense: a business trip charge with an invoice from the employee to the business, under the admin context's business trip tax category. Lines with a Travel Record go to a trip made for that record, other travel lines to a trip made for their expense report, and a NetSuite employee seen for the first time gets a business of their own. Lines already synced are left alone, so running it again over the same range adds only what is new. Non-travel lines, corporate card lines and reports not yet approved are skipped and listed with the reason. No ledger records are generated. Fails when no NetSuite credentials are saved or the admin context has no business trip tax category"
    syncNetSuiteExpenseReports(
      "First expense report date to sync (YYYY-MM-DD)"
      fromDate: TimelessDate!
      "Last expense report date to sync (YYYY-MM-DD)"
      toDate: TimelessDate!
    ): NetSuiteSyncResult! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  "What a NetSuite sync brought into Accounter"
  type NetSuiteSyncResult {
    "An id for this sync run; it is not stored"
    id: ID!
    "The business trips the synced lines went to, new and existing"
    businessTripIds: [UUID!]!
    "How many business trips were created"
    businessTripsCreated: Int!
    "How many businesses were created for NetSuite employees"
    employeesCreated: Int!
    "How many expense lines became business trip expenses"
    expensesCreated: Int!
    "Lines left out, with the reason; lines synced before are not listed"
    skippedLines: [NetSuiteSkippedLine!]!
  }

  "An expense report line that a NetSuite sync left out"
  type NetSuiteSkippedLine {
    "The report's internal id and the line number, e.g. 36381:1"
    id: ID!
    "The expense report's number, as NetSuite shows it"
    expenseReportNumber: String
    line: Int!
    "Why the line was left out"
    reason: String!
  }
`;
