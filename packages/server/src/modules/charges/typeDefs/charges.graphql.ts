import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " One charge by id. Fails with an error when the id is unknown or outside the read scope. Use chargesByIDs for several ids and allCharges to search "
    charge(chargeId: UUID!): Charge! @requiresAuth
    " Charges by id, in the order asked. An empty list returns an empty list; if any id is unknown or outside the read scope the whole query fails (nodes returns null for such ids instead) "
    chargesByIDs(chargeIDs: [UUID!]!): [Charge!]! @requiresAuth
    " Search charges by filters, one numbered page at a time. A charge groups the bank transactions, documents (invoices, receipts), ledger records and misc expenses of one business event. Sorted by date, oldest first, unless filters.sortBy is set; pageInfo gives totalPages and totalRecords. Use charges for cursor paging, and filters.missingInfo for incomplete charges. "
    allCharges(
      " every filter is optional and they combine with AND; omitted returns every charge in the read scope "
      filters: ChargeFilter
      " zero-based page number: 0 is the first page. A negative value is an error "
      page: Int = 0
      " charges per page, 1 or more. The default returns every match in one page, so pass a limit "
      limit: Int = 999999
    ): PaginatedCharges! @requiresAuth
    " the charges that match the filters, as a cursor connection: ask for the first rows, then for the rows after the last cursor received (at most 500 rows per request) "
    charges(
      " same filters and default order (date, oldest first) as allCharges "
      filters: ChargeFilter
      " how many charges to return, 0 to 500; 0 returns none and only counts them: totalCount is the whole answer, and pageInfo.hasNextPage is false "
      first: Int = 30
      " a cursor from a previous edge or pageInfo.endCursor; omitted starts from the first charge. A cursor is a position in the list, so a charge added or removed between requests can repeat or skip one row "
      after: String
    ): ChargeConnection! @requiresAuth
    " one object by its id, whatever its type: a charge, a business or a tax category; any other id, or an object outside the read scope, gives null "
    node(id: ID!): Node @requiresAuth
    " several objects by id, in the order asked; null where node would give null "
    nodes(ids: [ID!]!): [Node]! @requiresAuth
    " Charges picked by an older, column-level rule, not by validation: for incomplete charges use charges with filters.missingInfo instead. This rule takes a charge with a bank transaction that has no counterparty, with a document that has no file or (unless its type is OTHER) no serial number, date, amount, currency, VAT, debtor or creditor, or with no description or no tags. It does not agree with validationData.missingInfo, so the two return different charges. Takes the same filters and paging as allCharges (page is zero-based, the default limit returns everything), but sorts by date newest first unless filters.sortBy is set. "
    chargesWithMissingRequiredInfo(
      " narrows the incomplete charges further, as in allCharges "
      filters: ChargeFilter
      " zero-based page number: 0 is the first page "
      page: Int = 0
      " charges per page, 1 or more. The default returns every match in one page "
      limit: Int = 999999
    ): PaginatedCharges! @requiresAuth
  }

  extend type Mutation {
    " Update one charge's own fields: description, type, tax category, flags, business trip, tags, accountant status, year spread. An omitted or null field is left as it is, so a value cannot be cleared; fields.tags and a non-empty fields.yearsOfRelevance replace the whole list. An APPROVED charge returns to PENDING when type, isDecreasedVAT, defaultTaxCategoryID, optionalVAT, optionalDocuments, businessTripID or yearsOfRelevance is passed without accountantApproval. Failures come back as CommonError. The stored ledger is not regenerated: call regenerateLedgerRecords afterwards. "
    updateCharge(chargeId: UUID!, fields: UpdateChargeInput!): UpdateChargeResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Apply the same fields to every listed charge, as updateCharge does for one. fields.tags replaces each charge's whole tag set and a non-empty fields.yearsOfRelevance replaces each charge's year spread. An empty chargeIds list returns CommonError. To give each charge its own description or type use updateChargesFields; to add or remove tags without replacing the rest use batchUpdateChargesTags. "
    batchUpdateCharges(chargeIds: [UUID!]!, fields: UpdateChargeInput!): BatchUpdateChargesResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " set each listed charge's own description and/or type in one call (up to 500 charges). A charge may be listed once and needs a userDescription or a type; if any charge is unknown nothing is written. A type change returns an APPROVED charge to PENDING "
    updateChargesFields(updates: [ChargeFieldsUpdateInput!]!): BatchUpdateChargesResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Mark a charge as a prior-period adjustment: its income or expense belongs to an earlier tax year than the one it is booked in. The tax computation then takes what the charge books in every later year (by invoice date) out of that year's taxable income, as TaxReportYear.priorPeriodAdjustments; the ledger and the profit and loss stay as they are, and the earlier year is not amended. A null belongsToYear removes the mark. Foreign tax withheld, donations and R&D of the charge give no credit and are in no three-year spread; TaxReportYear.warnings says so. Refused with code LEDGER_LOCK_ERROR when the change would alter the tax of a year through a locked ledger record of the charge, and refused when the charge has ledger records but books no income or expense after belongsToYear. An APPROVED charge returns to PENDING. The year-end tax charge is not regenerated: call regenerateLedgerRecords on it afterwards. Returns the charge "
    setChargePriorPeriodYear(
      " a charge of the business the request acts on "
      chargeId: UUID!
      " the tax year the income or expense belongs to, 2000 to 2100; null removes the mark "
      belongsToYear: Int
    ): Charge! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Merge charges into one: the transactions, documents, ledger records, misc expenses and other linked records of chargeIdsToMerge move to the base charge, and the merged charges are deleted with their own tags, description and year spread. Typical use: join the charge holding an invoice with the charge holding the bank transaction that paid it. The base charge keeps its own fields and returns from APPROVED to PENDING. Returns the base charge as it is after the merge. Refused with code LEDGER_LOCK_ERROR when a merged charge has locked ledger records (dated on or before the ledger lock date, or flagged as locked), because the merge would move them: make that charge the base instead. Unlocked records may be merged into a base charge that has locked records, which stay as they are. Refused when the charges do not all have the same priorPeriodYear. The merge runs in one transaction: when it fails (reported as CommonError or as a GraphQL error), nothing is moved, changed or deleted. "
    mergeCharges(
      " the charge that survives and receives everything "
      baseChargeID: UUID!
      " the charges to fold into the base charge; they are deleted. Do not include the base charge "
      chargeIdsToMerge: [UUID!]!
      " optional changes to the base charge, applied before the merge. Only type, isDecreasedVAT, isInvoicePaymentDifferentCurrency, optionalVAT, optionalDocuments, userDescription and accountantApproval are used; defaultTaxCategoryID, businessTripID, yearsOfRelevance and tags are ignored here "
      fields: UpdateChargeInput
    ): MergeChargeResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Delete an empty charge. Refused with an error while the charge still has transactions, documents, misc expenses, salary records, business trip payments, depreciation records or asset disposals; move or delete those first. A charge's own discussions (comments, notes and issues people wrote on it) are deleted with it, with all their messages, but only when discussionsToDelete says how many there are: otherwise it is refused with an error whose extensions carry code DISCUSSIONS_TO_DELETE_MISMATCH and discussions, the actual number. Everything is deleted in one transaction; a refused or failed delete changes nothing. Returns true "
    deleteCharge(
      chargeId: UUID!
      " how many discussions of the charge's own will be deleted with it, as shown to the user; omit or 0 when it has none. Any other number than the actual one is refused, and the error states the actual number "
      discussionsToDelete: Int
    ): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
  }

  " The central aggregate: one business event of one owning business, grouping its bank/card transactions, its documents (invoice, receipt), the ledger records generated from them and its misc expenses. Not a bank charge or a single payment. The concrete type (CommonCharge, SalaryCharge, ...) follows the charge type, see ChargeType "
  interface Charge implements Node {
    id: ID!
    " owning business (financial entity) of this charge "
    ownerId: UUID!
    " VAT of the charge's documents, in their currency: the sum over its invoices, or over its receipts when it has no invoice. Negative when the owner is the debtor (an expense). Null when no document carries VAT or the documents are in several currencies "
    vat: FinancialAmount
    " not implemented: always null "
    withholdingTax: FinancialAmount
    " the charge's amount: the total of its documents (invoices, else receipts, else proformas) in their currency, else the sum of its transactions in their currency; a PAYROLL charge uses its transactions. Positive is income, negative is an expense. Null when there is no amount or the currencies are mixed "
    totalAmount: FinancialAmount
    " true when the charge has depreciation records (a fixed asset or property purchase) "
    property: Boolean
    " the decreased-VAT flag of the charge, set with UpdateChargeInput.isDecreasedVAT "
    decreasedVAT: Boolean
    " true when the charge is marked as invoiced in one currency and paid in another "
    isInvoicePaymentDifferentCurrency: Boolean
    " the charge's own free-text description, written by the user "
    userDescription: String
    " earliest event date of the charge's transactions "
    minEventDate: TimelessDate
    " earliest debit date of the charge's transactions "
    minDebitDate: TimelessDate
    " earliest date of the charge's documents (invoices and receipts when it has any, else any document) "
    minDocumentsDate: TimelessDate
    " latest event date of the charge's transactions "
    maxEventDate: TimelessDate
    " latest debit date of the charge's transactions "
    maxDebitDate: TimelessDate
    " latest date of the charge's documents "
    maxDocumentsDate: TimelessDate
    " counts of the linked records and the ledger status "
    metadata: ChargeMetadata
    " the tax years the charge is spread over, when its expense or income belongs to years other than its dates; empty or null when the charge is not spread "
    yearsOfRelevance: [YearOfRelevance!]
    " the earlier tax year the charge's income or expense belongs to, when it was booked in a later year because the earlier one was closed (see setChargePriorPeriodYear); null when the charge is not marked. Unlike yearsOfRelevance it moves no ledger record "
    priorPeriodYear: Int
    " true when VAT is marked as not required for this charge, so missing VAT is not reported "
    optionalVAT: Boolean
    " true when the charge is marked as not needing documents, so missing documents are not reported "
    optionalDocuments: Boolean
  }

  " a regular income or expense charge (ChargeType COMMON): documents such as an invoice or a receipt and the bank transactions that pay them. Fields are described on the Charge interface "
  type CommonCharge implements Node & Charge {
    id: ID!
    ownerId: UUID!
    vat: FinancialAmount
    withholdingTax: FinancialAmount
    totalAmount: FinancialAmount
    property: Boolean
    decreasedVAT: Boolean
    isInvoicePaymentDifferentCurrency: Boolean
    userDescription: String
    minEventDate: TimelessDate
    minDebitDate: TimelessDate
    minDocumentsDate: TimelessDate
    maxEventDate: TimelessDate
    maxDebitDate: TimelessDate
    maxDocumentsDate: TimelessDate
    metadata: ChargeMetadata
    yearsOfRelevance: [YearOfRelevance!]
    priorPeriodYear: Int
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " a currency conversion charge (ChargeType CONVERSION): the transactions on both sides of an exchange between the owner's accounts. Fields are described on the Charge interface "
  type ConversionCharge implements Node & Charge {
    id: ID!
    ownerId: UUID!
    vat: FinancialAmount
    withholdingTax: FinancialAmount
    totalAmount: FinancialAmount
    property: Boolean
    decreasedVAT: Boolean
    isInvoicePaymentDifferentCurrency: Boolean
    userDescription: String
    minEventDate: TimelessDate
    minDebitDate: TimelessDate
    minDocumentsDate: TimelessDate
    maxEventDate: TimelessDate
    maxDebitDate: TimelessDate
    maxDocumentsDate: TimelessDate
    metadata: ChargeMetadata
    yearsOfRelevance: [YearOfRelevance!]
    priorPeriodYear: Int
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " a salary payment charge (ChargeType PAYROLL). Fields are described on the Charge interface "
  type SalaryCharge implements Node & Charge {
    id: ID!
    ownerId: UUID!
    vat: FinancialAmount
    withholdingTax: FinancialAmount
    totalAmount: FinancialAmount
    property: Boolean
    decreasedVAT: Boolean
    isInvoicePaymentDifferentCurrency: Boolean
    userDescription: String
    minEventDate: TimelessDate
    minDebitDate: TimelessDate
    minDocumentsDate: TimelessDate
    maxEventDate: TimelessDate
    maxDebitDate: TimelessDate
    maxDocumentsDate: TimelessDate
    metadata: ChargeMetadata
    yearsOfRelevance: [YearOfRelevance!]
    priorPeriodYear: Int
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " a transfer between the owner's own financial accounts (ChargeType INTERNAL). Fields are described on the Charge interface "
  type InternalTransferCharge implements Node & Charge {
    id: ID!
    ownerId: UUID!
    vat: FinancialAmount
    withholdingTax: FinancialAmount
    totalAmount: FinancialAmount
    property: Boolean
    decreasedVAT: Boolean
    isInvoicePaymentDifferentCurrency: Boolean
    userDescription: String
    minEventDate: TimelessDate
    minDebitDate: TimelessDate
    minDocumentsDate: TimelessDate
    maxEventDate: TimelessDate
    maxDebitDate: TimelessDate
    maxDocumentsDate: TimelessDate
    metadata: ChargeMetadata
    yearsOfRelevance: [YearOfRelevance!]
    priorPeriodYear: Int
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " a dividend payment charge (ChargeType DIVIDEND). Fields are described on the Charge interface "
  type DividendCharge implements Node & Charge {
    id: ID!
    ownerId: UUID!
    vat: FinancialAmount
    withholdingTax: FinancialAmount
    totalAmount: FinancialAmount
    property: Boolean
    decreasedVAT: Boolean
    isInvoicePaymentDifferentCurrency: Boolean
    userDescription: String
    minEventDate: TimelessDate
    minDebitDate: TimelessDate
    minDocumentsDate: TimelessDate
    maxEventDate: TimelessDate
    maxDebitDate: TimelessDate
    maxDocumentsDate: TimelessDate
    metadata: ChargeMetadata
    yearsOfRelevance: [YearOfRelevance!]
    priorPeriodYear: Int
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " a charge attached to a business trip (ChargeType BUSINESS_TRIP). Fields are described on the Charge interface "
  type BusinessTripCharge implements Node & Charge {
    id: ID!
    ownerId: UUID!
    vat: FinancialAmount
    withholdingTax: FinancialAmount
    totalAmount: FinancialAmount
    property: Boolean
    decreasedVAT: Boolean
    isInvoicePaymentDifferentCurrency: Boolean
    userDescription: String
    minEventDate: TimelessDate
    minDebitDate: TimelessDate
    minDocumentsDate: TimelessDate
    maxEventDate: TimelessDate
    maxDebitDate: TimelessDate
    maxDocumentsDate: TimelessDate
    metadata: ChargeMetadata
    yearsOfRelevance: [YearOfRelevance!]
    priorPeriodYear: Int
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " a monthly VAT payment to the tax authority (ChargeType VAT). Fields are described on the Charge interface "
  type MonthlyVatCharge implements Node & Charge {
    id: ID!
    ownerId: UUID!
    vat: FinancialAmount
    withholdingTax: FinancialAmount
    totalAmount: FinancialAmount
    property: Boolean
    decreasedVAT: Boolean
    isInvoicePaymentDifferentCurrency: Boolean
    userDescription: String
    minEventDate: TimelessDate
    minDebitDate: TimelessDate
    minDocumentsDate: TimelessDate
    maxEventDate: TimelessDate
    maxDebitDate: TimelessDate
    maxDocumentsDate: TimelessDate
    metadata: ChargeMetadata
    yearsOfRelevance: [YearOfRelevance!]
    priorPeriodYear: Int
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " a bank deposit charge (ChargeType BANK_DEPOSIT). Fields are described on the Charge interface "
  type BankDepositCharge implements Node & Charge {
    id: ID!
    ownerId: UUID!
    vat: FinancialAmount
    withholdingTax: FinancialAmount
    totalAmount: FinancialAmount
    property: Boolean
    decreasedVAT: Boolean
    isInvoicePaymentDifferentCurrency: Boolean
    userDescription: String
    minEventDate: TimelessDate
    minDebitDate: TimelessDate
    minDocumentsDate: TimelessDate
    maxEventDate: TimelessDate
    maxDebitDate: TimelessDate
    maxDocumentsDate: TimelessDate
    metadata: ChargeMetadata
    yearsOfRelevance: [YearOfRelevance!]
    priorPeriodYear: Int
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " a foreign securities trade charge (ChargeType FOREIGN_SECURITIES). Fields are described on the Charge interface "
  type ForeignSecuritiesCharge implements Node & Charge {
    id: ID!
    ownerId: UUID!
    vat: FinancialAmount
    withholdingTax: FinancialAmount
    totalAmount: FinancialAmount
    property: Boolean
    decreasedVAT: Boolean
    isInvoicePaymentDifferentCurrency: Boolean
    userDescription: String
    minEventDate: TimelessDate
    minDebitDate: TimelessDate
    minDocumentsDate: TimelessDate
    maxEventDate: TimelessDate
    maxDebitDate: TimelessDate
    maxDocumentsDate: TimelessDate
    metadata: ChargeMetadata
    yearsOfRelevance: [YearOfRelevance!]
    priorPeriodYear: Int
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " the bank account debit that pays a credit card statement (ChargeType CREDITCARD_BANK). Fields are described on the Charge interface "
  type CreditcardBankCharge implements Node & Charge {
    id: ID!
    ownerId: UUID!
    vat: FinancialAmount
    withholdingTax: FinancialAmount
    totalAmount: FinancialAmount
    property: Boolean
    decreasedVAT: Boolean
    isInvoicePaymentDifferentCurrency: Boolean
    userDescription: String
    minEventDate: TimelessDate
    minDebitDate: TimelessDate
    minDocumentsDate: TimelessDate
    maxEventDate: TimelessDate
    maxDebitDate: TimelessDate
    maxDocumentsDate: TimelessDate
    metadata: ChargeMetadata
    yearsOfRelevance: [YearOfRelevance!]
    priorPeriodYear: Int
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " The kind of a charge. It decides how the charge's ledger is generated and whether it needs documents. A charge with no stored type gets one derived from its businesses and transactions each time it is read; CONVERSION, PAYROLL and FINANCIAL are never derived. A stored type does not make missing info go away: pick the type the charge really is "
  enum ChargeType {
    " regular income or expense: documents (invoice, receipt) and the bank transactions that pay them. The result when no other type applies "
    COMMON
    " currency conversion between the owner's accounts (ConversionCharge) "
    CONVERSION
    " salary payment (SalaryCharge) "
    PAYROLL
    " transfer between the owner's own financial accounts (InternalTransferCharge). Derived when the charge's transactions are on more than one account "
    INTERNAL
    " dividend payment. Derived when one of the admin context's dividend businesses is among the charge's businesses "
    DIVIDEND
    " charge attached to a business trip "
    BUSINESS_TRIP
    " monthly VAT payment (MonthlyVatCharge). Derived when the counterparty is the VAT authority business "
    VAT
    " bank deposit movement. Derived when the bank deposits business is among the charge's businesses "
    BANK_DEPOSIT
    " foreign securities trade. Derived when a securities business is among the charge's businesses "
    FOREIGN_SECURITIES
    " the bank debit that pays a credit card statement. Derived when the counterparty is one of the admin context's credit card businesses "
    CREDITCARD_BANK
    " accounting-only charge with no bank transactions, such as revaluation, tax expenses, depreciation, reserves or a balance entry (FinancialCharge). Created by the generate...Charge mutations only: an update that would give this type to a charge holding bank transactions is refused "
    FINANCIAL
  }

  " Filters for listing charges. Every filter is optional and they combine with AND. Trap: byOwners matches the business that owns the charge, byBusinesses matches the counterparties and other entities it touches "
  input ChargeFilter {
    " Include only charges whose main date is on or after this date (inclusive). The main date is the earliest document date, else the earliest transaction event date. Charges with neither, such as FINANCIAL charges, are left out: use fromAnyDate for them "
    fromDate: TimelessDate
    " Include only charges whose main date is on or before this date (inclusive); it compares the latest document date, else the latest transaction event date "
    toDate: TimelessDate
    " Include only charges whose latest date of any kind is on or after this date (inclusive); with toAnyDate that is an overlap test, not containment. The dates are document dates, transaction event and debit dates, ledger invoice and value dates. A charge matches when its latest date is on or after fromAnyDate and its earliest is on or before toAnyDate, so one that began before the period and ended after it matches with no date inside. For the charges that belong to a period use fromDate and toDate "
    fromAnyDate: TimelessDate
    " Include only charges whose earliest date of any kind is on or before this date (inclusive): a document, transaction or ledger date. See fromAnyDate for what the two do together "
    toAnyDate: TimelessDate
    " Include only charges owned by any of these businesses (the charge's ownerId). For the other party use byBusinesses "
    byOwners: [UUID!]
    " Include only charges with a transaction on any of these financial accounts (bank account, credit card) "
    byFinancialAccounts: [UUID!]
    " Exclude charges with a transaction on any of these financial accounts "
    excludedFinancialAccounts: [UUID!]
    " Include only charges that reference any of these financial entities (a business or a tax category), whether through its transactions, documents, ledger records or misc expenses. It does not match the charge's owner, nor the charge's own assigned tax category (charges.tax_category_id) "
    byBusinesses: [UUID!]
    " Exclude charges that reference any of these financial entities, matched as in byBusinesses "
    excludedBusinesses: [UUID!]
    " Include only charges carrying any of these tags. The values are tag ids (UUIDs from allTags), not tag names "
    byTags: [String!]
    " Exclude charges carrying any of these tags. The values are tag ids (UUIDs), not tag names "
    excludedTags: [String!]
    " Include only charges where this text appears, case-insensitive, in the charge description, a transaction's bank description or reference, a document's description, remarks or serial number, or a counterparty name. Text with a digit also matches transaction amounts and document total and VAT amounts "
    freeText: String
    " Exclude charges where this text appears, matched as in freeText "
    excludedFreeText: String
    " sort order; omitted sorts by DATE: the earliest transaction debit date first, and not the main date (document date first) that fromDate and toDate test. So charges filtered into a period by their document date come back ordered by the debit date of their payment, which can fall outside the period. Ascending in allCharges and charges, descending in chargesWithMissingRequiredInfo. ChargeSortByField.DATE lists the fallbacks "
    sortBy: ChargeSortBy
    " Include only income or only expense charges, judged by the sum of the charge's transactions. Omitted means ALL "
    chargesType: ChargeFilterType
    " Include only charges resolved to one of these concrete types (by __typename). Decided per charge after the query, so every matching charge is loaded first: slow on a wide filter, narrow it by dates "
    byChargeTypes: [ChargeType!]
    " Include only charges tied to one of these business trips "
    byBusinessTrips: [UUID!]
    " Include only charges tied to a business trip that any of these employees or other travellers went on: the ids of BusinessTrip.attendees "
    byTripTravellers: [UUID!]
    " Include only charges with a missing counterparty: a transaction without a business, or a document without a creditor / debtor "
    withMissingCounterparty: Boolean
    " Include only charges with the 'Invoice-Payment currency difference' switch on: main documents in one currency, paid by main transactions in another "
    withInvoicePaymentCurrencyDiff: Boolean
    " Include only charges with a foreign (SWIFT) transfer the bank does not report as done: pending, awaiting the foreign bank, or cancelled by the sender "
    withIncompleteTransfers: Boolean
    " Include only charges whose accountant review status is one of these "
    accountantStatus: [AccountantStatus!]
  }

  " filter charges by income / expense flow, judged by the sum of the charge's transaction amounts "
  enum ChargeFilterType {
    " no income / expense filter "
    ALL
    " the charge's transactions sum to more than zero (money in). A charge with no transactions is not matched "
    INCOME
    " the charge's transactions sum to zero or less (money out). A charge with no transactions is not matched "
    EXPENSE
  }

  " input variables for sorting charges "
  input ChargeSortBy {
    field: ChargeSortByField!
    " true or omitted sorts ascending, false descending "
    asc: Boolean
  }

  " fields that can be used to sort charges "
  enum ChargeSortByField {
    " the charge's earliest transaction debit date (else event date, document date, ledger date): not the main date that ChargeFilter.fromDate and toDate test. In full: the earliest debit date of its transactions other than fee lines (of all of them when every line is a fee: a SWIFT fee is booked on the day the transfer started, not the day the money arrived), else the earliest transaction event date, else the earliest document date, else the earliest ledger value date, else the earliest ledger invoice date, else the earliest date of a securities execution the charge books. Ties go by the main date (earliest document date, else earliest transaction event date), then by id. A charge with an invoice and a later payment is filtered by the invoice date and sorted by the debit date of the payment "
    DATE
    " the signed amount of the charge: its documents total, else the sum of its transactions (expenses are negative) "
    AMOUNT
    " the same amount as AMOUNT, ignoring the sign "
    ABS_AMOUNT
    " the name of the business trip the charge belongs to; the charges of one trip together, by date, and charges of no trip last "
    BUSINESS_TRIP
    " the name of the traveller of the charge's business trip (the first by name, when there are several); the charges of one trip together, by date, and charges of no trip last "
    TRIP_TRAVELLER
  }

  " one numbered page of charges, as returned by allCharges and chargesWithMissingRequiredInfo "
  type PaginatedCharges {
    " the charges of the requested page "
    nodes: [Charge!]!
    " totalPages and totalRecords for the whole filtered list "
    pageInfo: PageInfo!
  }

  " a window on the charges that match a filter, in the order the filter sorts them "
  type ChargeConnection {
    edges: [ChargeEdge!]!
    pageInfo: ConnectionPageInfo!
    " how many charges match the filter, in this window or not "
    totalCount: Int!
  }

  " a charge and its place in a ChargeConnection "
  type ChargeEdge {
    " pass as after to get the charges that follow this one "
    cursor: String!
    node: Charge!
  }

  " New values for a charge, used by updateCharge, batchUpdateCharges and mergeCharges. An omitted or null field is left as it is, so no field can be cleared this way "
  input UpdateChargeInput {
    " reclassify the charge, see ChargeType. Several types relax the document requirement "
    type: ChargeType
    " the charge's decreased-VAT flag, read back as Charge.decreasedVAT "
    isDecreasedVAT: Boolean
    " true when the invoice and its payment are legitimately in different currencies; without it ledger validation reports the currency mismatch as an error "
    isInvoicePaymentDifferentCurrency: Boolean
    " replace the user-written description of the charge "
    userDescription: String
    " id of the tax category to book the charge to, overriding the one its counterparty gives "
    defaultTaxCategoryID: UUID
    " attach the charge to this business trip. The all-zero UUID (00000000-0000-0000-0000-000000000000) detaches it from its current trip "
    businessTripID: UUID
    " spread the charge across tax years, one entry per year. A non-empty list replaces the whole existing spread; an empty list changes nothing "
    yearsOfRelevance: [YearOfRelevanceInput!]
    " mark the charge as exempt from the VAT check (true) or subject to it (false) "
    optionalVAT: Boolean
    " mark the charge as not needing documents (true) or needing them (false), so it stops showing as missing documents "
    optionalDocuments: Boolean
  }

  " one charge's new values for updateChargesFields; an omitted or null field is left as it is "
  input ChargeFieldsUpdateInput {
    chargeId: UUID!
    " replace the user-written description of the charge "
    userDescription: String
    " reclassify the charge, see ChargeType "
    type: ChargeType
  }

  " one tax year of a charge's spread, as input "
  input YearOfRelevanceInput {
    " a date inside the tax year this part of the charge belongs to, YYYY-MM-DD; only its year is used "
    year: TimelessDate!
    " the part of the charge booked to that year; omit to give the year an equal share of what the other entries leave "
    amount: Float
  }

  " result type for updateCharge "
  union UpdateChargeResult = UpdateChargeSuccessfulResult | CommonError

  " result type for batchUpdateCharges, updateChargesFields and batchUpdateChargesAccountantApproval "
  union BatchUpdateChargesResult = BatchUpdateChargesSuccessfulResult | CommonError

  " successful result type for updateCharge "
  type UpdateChargeSuccessfulResult {
    " the charge after the update "
    charge: Charge!
  }

  " successful result type for batchUpdateCharges "
  type BatchUpdateChargesSuccessfulResult {
    " the updated charges "
    charges: [Charge!]!
  }

  " result type for mergeCharge "
  union MergeChargeResult = MergeChargeSuccessfulResult | CommonError

  " successful result type for mergeCharge "
  type MergeChargeSuccessfulResult {
    " the base charge after the merge, now holding the merged charges' records "
    charge: Charge!
  }

  " counts of the records linked to a charge, and its ledger status "
  type ChargeMetadata {
    " when the initial charge was created from the first event we found "
    createdAt: DateTime!
    " when the charge was last updated "
    updatedAt: DateTime!
    " number of invoice-type documents on the charge: INVOICE, INVOICE_RECEIPT and CREDIT_INVOICE "
    invoicesCount: Int!
    " number of receipt-type documents on the charge: RECEIPT and INVOICE_RECEIPT (an INVOICE_RECEIPT counts here and in invoicesCount) "
    receiptsCount: Int!
    " number of documents of any type on the charge "
    documentsCount: Int!
    " true when the charge has an issued document whose status is still OPEN (not yet paid or closed) "
    openDocuments: Boolean!
    " number of bank / card transactions on the charge "
    transactionsCount: Int!
    " ids of every business the charge touches, when there is more than one; empty otherwise "
    optionalBusinesses: [String!]!
    " number of stored ledger records of the charge "
    ledgerCount: Int!
    " number of misc expenses on the charge "
    miscExpensesCount: Int!
    " the stored ledger compared with a fresh generation, see LedgerValidationStatus. Costly: it generates the charge's ledger, so select it only for the charges you need "
    invalidLedger: LedgerValidationStatus!
  }

  " the stored ledger of a charge compared against a fresh generation from the charge "
  enum LedgerValidationStatus {
    " a fresh generation matches the stored records. Also reported for an empty COMMON charge. Records frozen by the ledger lock count as matching when the generation still produces them "
    VALID
    " generating the ledger fails, reports errors or does not balance "
    INVALID
    " generation succeeds but differs from the stored records: the charge changed after its ledger was written, run regenerateLedgerRecords "
    DIFF
    " not compared, so it says nothing about the ledger: the request reads several businesses and the charge belongs to another one than the business the request works in, whose settings a generation needs. Read the charge again with only its own business (ownerId) in scope. The stored records and ledgerCount are right as they are "
    NOT_CHECKED
  }

  extend interface Document {
    " the charge the document belongs to; null when it has none "
    charge: Charge
  }

  extend interface FinancialDocument {
    " the charge the document belongs to; null when it has none "
    charge: Charge
  }

  extend type Proforma {
    charge: Charge
  }

  extend type Receipt {
    charge: Charge
  }

  extend type Invoice {
    charge: Charge
  }

  extend type InvoiceReceipt {
    charge: Charge
  }

  extend type CreditInvoice {
    charge: Charge
  }

  extend type Unprocessed {
    charge: Charge
  }

  extend type OtherDocument {
    charge: Charge
  }

  extend interface Transaction {
    " the charge the transaction belongs to "
    charge: Charge!
  }

  extend type CommonTransaction {
    charge: Charge!
  }

  extend type ConversionTransaction {
    charge: Charge!
  }

  extend type DeleteDocumentResult {
    " the charge the deleted document belonged to, unless it was left empty and deleted too "
    charge: Charge
  }

  extend interface FinancialAccount {
    " not implemented: it has no resolver, so selecting it fails. Use allCharges with filters.byFinancialAccounts "
    charges(filter: ChargeFilter): [Charge!]!
  }

  extend type BankFinancialAccount {
    charges(filter: ChargeFilter): [Charge!]!
  }

  extend type CardFinancialAccount {
    charges(filter: ChargeFilter): [Charge!]!
  }

  extend type CryptoWalletFinancialAccount {
    charges(filter: ChargeFilter): [Charge!]!
  }

  extend type ForeignSecuritiesFinancialAccount {
    charges(filter: ChargeFilter): [Charge!]!
  }

  extend type BankDepositFinancialAccount {
    charges(filter: ChargeFilter): [Charge!]!
  }

  extend type LtdFinancialEntity {
    charges(filter: ChargeFilter, page: Int = 1, limit: Int = 999999): PaginatedCharges!
  }

  extend type PersonalFinancialEntity {
    charges(filter: ChargeFilter, page: Int = 1, limit: Int = 999999): PaginatedCharges!
  }

  extend interface Business {
    " not implemented: it has no resolver, so selecting it fails. Use allCharges with filters.byBusinesses "
    charges(filter: ChargeFilter, page: Int = 1, limit: Int = 999999): PaginatedCharges!
  }

  " one tax year of a charge's spread "
  type YearOfRelevance {
    " a date inside the tax year, YYYY-MM-DD "
    year: String!
    " the part of the charge booked to that year; null when it was left to be shared out "
    amount: Float
  }
`;
