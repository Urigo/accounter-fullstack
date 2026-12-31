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
    "The bank accounts and credit cards of the current business as a NetSuite bank feed offers them for linking: one per account and currency, since a NetSuite account has a single currency. Only accounts with transactions are listed. The NetSuite bank feed plug-in calls it with an API key of the netsuite_bank_feed role"
    netSuiteBankFeedAccounts(
      "The ID of the NetSuite account the plug-in runs in, e.g. 1234567_SB1. Accounter remembers what each one read. Only the plug-in sends it"
      netSuiteAccountId: String
    ): [NetSuiteBankFeedAccount!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant", "netsuite_bank_feed"])
    "The transactions of bank feed accounts within date ranges, for NetSuite's bank data import (Match Bank Data). With them come those from before the range that reached Accounter late, after NetSuite first read the account. Each request names an account by its mapping key; an unknown key comes back as a failure reason on that statement, not as an error. An answer holds about 5,000 transactions: send the request again, with continueFrom, for each account that has one"
    netSuiteBankFeedTransactions(
      "One entry per linked account, up to 500"
      requests: [NetSuiteBankFeedRequest!]!
      "The ID of the NetSuite account the plug-in runs in, e.g. 1234567_SB1. Accounter remembers what each one read, and sends it what comes late. Only the plug-in sends it"
      netSuiteAccountId: String
    ): [NetSuiteBankFeedStatement!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant", "netsuite_bank_feed"])
    "The transactions of one bank feed account as a CSV file in NetSuite's own template, to upload by hand (Transactions > Bank > Banking Import History > Upload File) for an account that the bank feed plug-in does not read. NetSuite skips a line it already has only when every word of it is the same, so upload each period once"
    netSuiteBankStatementFile(
      "The account and the dates; the range is at most 366 days"
      request: NetSuiteBankFeedRequest!
    ): NetSuiteBankStatementFile!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  "A bank account or credit card in one currency, as the NetSuite bank feed lists it for linking to a NetSuite account"
  type NetSuiteBankFeedAccount {
    "The account mapping key"
    id: ID!
    "The key NetSuite links the account by, e.g. 123456-ILS, or card-1234-ILS for a card. When two accounts share a number, the later one has the end of its id behind it. Stable as long as the account number is"
    accountMappingKey: String!
    "The name NetSuite shows for the account"
    displayName: String!
    "NetSuite's account type: BANK or CREDIT_CARD"
    accountType: String!
    "ISO currency code of the account's transactions, e.g. ILS"
    currency: String!
    "The bank the account is at or the issuer of the card, which NetSuite groups accounts by"
    groupName: String!
    "When the account's newest transaction reached Accounter, as a date-time in Israel without zone, e.g. 2026-12-17T08:30:00. NetSuite skips an account that was not updated since it last asked, so the plug-in is told the present moment, or the day after when more came since it asked today"
    lastUpdated: String!
    "The NetSuite accounts whose bank feed plug-in read this account, the latest first; empty when none did"
    reads: [NetSuiteBankFeedRead!]!
    "The Accounter financial account"
    financialAccountId: ID!
  }

  "When the bank feed plug-in of a NetSuite account last read a bank account or a card"
  type NetSuiteBankFeedRead {
    "The ID of the NetSuite account; that of a sandbox ends with its name, e.g. 1234567_SB1"
    netSuiteAccountId: ID!
    lastReadAt: DateTime!
  }

  "One account's request in a bank data import"
  input NetSuiteBankFeedRequest {
    "The key from netSuiteBankFeedAccounts"
    accountMappingKey: String!
    "First transaction date to include (YYYY-MM-DD)"
    fromDate: TimelessDate!
    "Last transaction date to include (YYYY-MM-DD)"
    toDate: TimelessDate!
    "The continueFrom of the answer that this request goes on from; the other fields stay as they were. Only for the bank feed: a file has the whole range"
    continueFrom: TimelessDate
  }

  "The transactions of one bank feed account for one request"
  type NetSuiteBankFeedStatement {
    "The account mapping key"
    id: ID!
    accountMappingKey: String!
    "ISO currency code, null when the account is unknown"
    currency: String
    "Why the account could not be read, e.g. an unknown key. NetSuite shows it in the Banking Import History"
    failureReason: String
    "The account's balance in this currency at the end of the range, when the bank reports balances"
    closingBalance: Float
    "The date the closing balance is as of: the end of the range, or today when that is later"
    dataAsOfDate: TimelessDate
    "Set when the answer was full before the last transaction of the account: send the same request again with it. Null when the account has them all"
    continueFrom: TimelessDate
    "Transactions by the date they happened, oldest first"
    transactions: [NetSuiteBankFeedTransaction!]!
  }

  "A bank transaction for NetSuite's bank data import"
  type NetSuiteBankFeedTransaction {
    "The Accounter transaction id, which NetSuite uses to detect duplicates"
    id: ID!
    "The date the transaction happened (YYYY-MM-DD)"
    date: TimelessDate!
    "Positive for money in, negative for money out, in the account's currency"
    amount: Float!
    "CREDIT, DEBIT or FEE, mapped by the plug-in to NetSuite's bank data types"
    transactionTypeCode: String!
    "The counterparty's name in Accounter, or in NetSuite when only what is open there says who it is"
    payee: String
    "The bank's description of the transaction, then the open order or bill in NetSuite it seems to pay"
    memo: String
    "The bank's reference number"
    reference: String
    "Who paid, for money that came in, which NetSuite looks for open invoices by"
    customerName: String
    "The customer's internal id in NetSuite, when exactly one open invoice or order there fits the receipt"
    customerId: String
    "The invoices the money seems to pay: those of the charge in Accounter, or the open one in NetSuite that fits"
    invoiceNumbers: [String!]!
  }

  "A bank statement to upload to NetSuite"
  type NetSuiteBankStatementFile {
    id: ID!
    fileName: String!
    mimeType: String!
    "The file, base64-encoded"
    encodedContent: String!
    transactionCount: Int!
  }
`;
