import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    "What the business still owes in NetSuite and has to pay by a day: bills of vendors, expense reports and journal entries that owe employees. Read live, with the bank details and the rate of withheld tax of who is owed. Something on hold is not listed. The most urgent first"
    netSuiteOpenPayables(
      "Everything due on this day or earlier (YYYY-MM-DD)"
      dueBy: TimelessDate!
    ): [NetSuitePayable!]! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    "The payment batches of the connected NetSuite account: open bills and expenses that are paid together. The latest payment date first"
    netSuitePaymentBatches: [NetSuitePaymentBatch!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    "Put open NetSuite bills and expenses into a batch that is paid together. Keeps the amounts and bank details as they are in NetSuite now. Nothing is paid, and nothing changes in NetSuite until postNetSuitePaymentBatch"
    createNetSuitePaymentBatch(input: NetSuitePaymentBatchInput!): NetSuitePaymentBatch!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Make the MASAV file of a batch (Hebrew: קובץ מס״ב), to upload at the bank, with one transfer for each payee. The bank pays only after someone approves the file there. Making it again gives the same transfers"
    createNetSuitePaymentFile(id: UUID!): NetSuitePaymentFile!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Tell NetSuite that a batch was paid. It gets one bill payment for each payee, with the tax that was withheld, and the bills and expenses are no longer open there. Expenses of employees in the batch become paid in Accounter too. A long batch is sent in parts: as long as items come back with neither a payment nor an error, call it again. What NetSuite refused comes back with the reason, and posting again sends only that"
    postNetSuitePaymentBatch(id: UUID!): NetSuitePaymentBatch!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Give up what NetSuite has no payment for in a batch, so that it can be paid another way. A batch without any payment in NetSuite is then CANCELLED. The payments that NetSuite has stay, and their batch is then POSTED. A file that is already at the bank has to be cancelled there"
    cancelNetSuitePaymentBatch(id: UUID!): NetSuitePaymentBatch!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  "Something the business still owes in NetSuite. Amounts are in its own currency"
  type NetSuitePayable {
    "What it is chosen by for a payment batch: the transaction's internal id and its line, e.g. 9001:4"
    id: ID!
    type: NetSuitePayableType!
    "The number NetSuite shows for the bill, report or entry"
    number: String
    date: TimelessDate!
    "The day it has to be paid; null when none was set"
    dueDate: TimelessDate
    "The internal id of the vendor or employee who is owed"
    entityId: ID!
    entityName: String!
    "The name their bank account is under"
    legalName: String
    isEmployee: Boolean!
    "Bank, branch and account, e.g. 12/001/123456; null when NetSuite has none"
    bankAccount: String
    "The number of the payable account it is on"
    payableAccountNumber: String
    "ISO currency code, e.g. ILS"
    currency: String!
    "The whole amount of the bill, report or entry"
    total: Float!
    "What is still owed of it"
    open: Float!
    "What the payee owes back in this currency, as a bill credit or an advance that nobody set off in NetSuite yet, so paying all that is open would pay too much. 0 when there is none, or when the integration role may not see credits"
    unusedCredit: Float!
    memo: String
    "How NetSuite says this vendor is paid, e.g. EFT or Wire"
    paymentMethod: String
    "The tax to withhold when it is paid (Hebrew: ניכוי מס במקור)"
    withholding(
      "The day it is paid, which decides the certificate that counts (YYYY-MM-DD); today by default"
      on: TimelessDate
    ): NetSuiteWithholding!
    "The payment batch it already waits in"
    batchName: String
    "What keeps it out of a MASAV file, or needs a second look before; empty when it can be paid"
    problems: [NetSuitePayableProblem!]!
    "The bill, report or entry in NetSuite"
    netSuiteUrl: URL!
  }

  "How much tax is withheld from a payment, and what says so"
  type NetSuiteWithholding {
    "In percent: by the vendor's withholding certificate that is valid on the payment date, otherwise by their withholding group. Always 0 for expenses of employees"
    rate: Float!
    "The last day of the vendor's certificate. Before the payment date when it has ended, and then the rate is by their group. Null when there is none"
    certificateUntil: TimelessDate
    "The vendor's withholding group, e.g. WHT30, when the rate is by it"
    group: String
  }

  "What is owed"
  enum NetSuitePayableType {
    BILL
    EXPENSE_REPORT
    JOURNAL_ENTRY
  }

  "What stands in the way of paying something with a MASAV file"
  enum NetSuitePayableProblem {
    "it already waits in another payment batch"
    IN_ANOTHER_BATCH
    "the employee already got this money back, as Accounter knows from the bank, a salary or a mark, and NetSuite does not know yet. A batch that is paid another way tells it"
    ALREADY_PAID
    "it is not in shekels"
    OTHER_CURRENCY
    "NetSuite says this vendor is paid another way, such as a check. It can still be chosen"
    OTHER_METHOD
    "NetSuite has no bank details for who is owed"
    NO_BANK_ACCOUNT
    "NetSuite has no valid ID or company number for who is owed"
    NO_TAX_ID
    "the integration role may not read withholding certificates, so the rate is only by the vendor's group. It can still be chosen"
    CERTIFICATE_UNREADABLE
  }

  "How a payment batch is paid"
  enum NetSuitePaymentMethod {
    "with a MASAV file that is uploaded at the bank"
    MASAV
    "another way, such as wire transfers. Accounter only tells NetSuite about it"
    OTHER
  }

  "How far a payment batch got"
  enum NetSuitePaymentBatchStatus {
    DRAFT
    "its bank file was made, and NetSuite does not know about it yet"
    FILE_CREATED
    "NetSuite has its payments. An item without one was given up"
    POSTED
    "it was given up before NetSuite had any of its payments"
    CANCELLED
  }

  "Open NetSuite bills and expenses that are paid together"
  type NetSuitePaymentBatch {
    id: UUID!
    "The name it also has in NetSuite, which can be searched for there"
    name: String!
    paymentDate: TimelessDate!
    method: NetSuitePaymentMethod!
    status: NetSuitePaymentBatchStatus!
    "The internal id of the bank or clearing account it is paid from"
    paymentAccountId: ID!
    "When the bank file was last made"
    fileCreatedAt: DateTime
    postedAt: DateTime
    createdAt: DateTime!
    "What it pays, for each currency in it"
    totals: [NetSuitePaymentTotal!]!
    "What is in it, by who is paid"
    items: [NetSuitePaymentItem!]!
  }

  "What a payment batch pays in one currency"
  type NetSuitePaymentTotal {
    id: ID!
    "ISO currency code, e.g. ILS"
    currency: String!
    "What goes out of the bank account"
    amount: Float!
    "Tax that is kept for the Tax Authority"
    withheld: Float!
  }

  "One bill, expense report or journal entry in a payment batch, as it was when the batch was made"
  type NetSuitePaymentItem {
    id: UUID!
    type: NetSuitePayableType!
    number: String
    dueDate: TimelessDate
    entityName: String!
    legalName: String
    "Bank, branch and account, e.g. 12/001/123456"
    bankAccount: String
    currency: String!
    "What was owed when the batch was made"
    open: Float!
    "Percent"
    withholdingRate: Float!
    withheld: Float!
    "What is paid, after tax was withheld"
    amount: Float!
    memo: String
    "The bill, report or entry in NetSuite"
    netSuiteUrl: URL!
    "The payment in NetSuite; null until it is posted"
    paymentUrl: URL
    "Why NetSuite does not have the payment; null unless something went wrong"
    error: String
  }

  "A new payment batch"
  input NetSuitePaymentBatchInput {
    "Has to be different for every batch, e.g. masav-2026-01-10. At most 60 characters"
    name: String!
    "The day the money moves (YYYY-MM-DD)"
    paymentDate: TimelessDate!
    "MASAV by default"
    method: NetSuitePaymentMethod
    "The internal id of the bank or clearing account; the one in the NetSuite settings by default"
    paymentAccountId: ID
    items: [NetSuitePaymentItemInput!]!
  }

  "Something to pay in a batch"
  input NetSuitePaymentItemInput {
    "The id from netSuiteOpenPayables"
    payableId: ID!
    "How much of what is owed to settle, before tax is withheld; all of it by default"
    amount: Float
    "Percent of tax to withhold; the one of NetSuitePayable.withholding on the payment date by default"
    withholdingRate: Float
  }

  "A bank file of a payment batch"
  type NetSuitePaymentFile {
    "The id of the batch"
    id: ID!
    fileName: String!
    mimeType: String!
    "the file as base64"
    encodedContent: String!
    paymentCount: Int!
    "What the file pays, in shekels"
    total: Float!
    "Things worth a second look before the file goes to the bank, such as two transfers to one account"
    warnings: [String!]!
    batch: NetSuitePaymentBatch!
  }
`;
