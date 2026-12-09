import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    charge(chargeId: UUID!): Charge! @requiresAuth
    chargesByIDs(chargeIDs: [UUID!]!): [Charge!]! @requiresAuth
    allCharges(filters: ChargeFilter, page: Int = 0, limit: Int = 999999): PaginatedCharges!
      @requiresAuth
    " the charges that match the filters, as a cursor connection: ask for the first rows, then for the rows after the last cursor received (at most 500 rows per request) "
    charges(filters: ChargeFilter, first: Int = 30, after: String): ChargeConnection! @requiresAuth
    " one object by its id, whatever its type; charges are the only objects that can be fetched this way today, and any other id, or a charge outside the read scope, gives null "
    node(id: ID!): Node @requiresAuth
    " several objects by id, in the order asked; null where node would give null "
    nodes(ids: [ID!]!): [Node]! @requiresAuth
    chargesWithMissingRequiredInfo(
      filters: ChargeFilter
      page: Int = 0
      limit: Int = 999999
    ): PaginatedCharges! @requiresAuth
  }

  extend type Mutation {
    updateCharge(chargeId: UUID!, fields: UpdateChargeInput!): UpdateChargeResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    batchUpdateCharges(chargeIds: [UUID!]!, fields: UpdateChargeInput!): BatchUpdateChargesResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " set each listed charge's own description and/or type in one call (up to 500 charges) "
    updateChargesFields(updates: [ChargeFieldsUpdateInput!]!): BatchUpdateChargesResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    mergeCharges(
      baseChargeID: UUID!
      chargeIdsToMerge: [UUID!]!
      fields: UpdateChargeInput
    ): MergeChargeResult! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    deleteCharge(chargeId: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " represent a complex type for grouped charge with ledger info, bank/card transactions and documents "
  interface Charge implements Node {
    id: ID!
    " owning business (financial entity) of this charge "
    ownerId: UUID!
    " calculated field based on the actual ledger records, optional because not all charges has VAT "
    vat: FinancialAmount
    " withholding tax "
    withholdingTax: FinancialAmount
    " the total amount of the charge "
    totalAmount: FinancialAmount
    " פחת, ציוד  "
    property: Boolean
    " decreased VAT for property-related charges "
    decreasedVAT: Boolean
    " is invoice currency different from the payment currency"
    isInvoicePaymentDifferentCurrency: Boolean
    " user custom description "
    userDescription: String
    " minimal event date from linked transactions "
    minEventDate: TimelessDate
    " minimal debit date from linked transactions "
    minDebitDate: TimelessDate
    " minimal date from linked documents "
    minDocumentsDate: TimelessDate
    " maximal event date from linked transactions "
    maxEventDate: TimelessDate
    " maximal debit date from linked transactions "
    maxDebitDate: TimelessDate
    " maximal date from linked documents "
    maxDocumentsDate: TimelessDate
    " metadata about the charge "
    metadata: ChargeMetadata
    " the tax year in which the action took place "
    yearsOfRelevance: [YearOfRelevance!]
    " flag for optional VAT "
    optionalVAT: Boolean
    " flag for optional documents "
    optionalDocuments: Boolean
  }

  " common charge "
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
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " charge with conversion transactions "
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
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " charge with conversion transactions "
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
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " charge of internal transfer "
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
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " charge of dividends "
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
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " charge of dividends "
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
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " charge of monthly VAT payment "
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
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " charge of bank deposits "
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
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " charge of foreign securities "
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
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " charge of creditcard over bank account "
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
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " Charge type enum "
  enum ChargeType {
    COMMON
    CONVERSION
    PAYROLL
    INTERNAL
    DIVIDEND
    BUSINESS_TRIP
    VAT
    BANK_DEPOSIT
    FOREIGN_SECURITIES
    CREDITCARD_BANK
    FINANCIAL
  }

  " input variables for charge filtering "
  input ChargeFilter {
    " Include only charges with main date occurred after this date "
    fromDate: TimelessDate
    " Include only charges with main date  occurred before this date "
    toDate: TimelessDate
    " Include only charges with any doc/transaction date occurred after this date "
    fromAnyDate: TimelessDate
    " Include only charges with any doc/transaction date occurred before this date "
    toAnyDate: TimelessDate
    " Include only charges related to specific owners financial entities "
    byOwners: [UUID!]
    " Include only charges related to specific financial accounts "
    byFinancialAccounts: [UUID!]
    " Exclude charges related to any of these financial accounts "
    excludedFinancialAccounts: [UUID!]
    " Include only charges that reference any of these financial entities (a business or a tax category), whether through its transactions, documents, ledger records or misc expenses. It does not match the charge's owner, nor the charge's own assigned tax category (charges.tax_category_id) "
    byBusinesses: [UUID!]
    " Exclude charges including any of these businesses "
    excludedBusinesses: [UUID!]
    " Include only charges with those tags "
    byTags: [String!]
    " Exclude charges carrying any of these tags "
    excludedTags: [String!]
    " Include only charges with user description | transactions description / reference | documents description / remarks / serial that contains this text "
    freeText: String
    " Exclude charges with user description | transactions description / reference | documents description / remarks / serial that contains this text "
    excludedFreeText: String
    sortBy: ChargeSortBy
    chargesType: ChargeFilterType
    " Include only charges resolved to one of these concrete types (by __typename) "
    byChargeTypes: [ChargeType!]
    " Include only charges tied to one of these business trips "
    byBusinessTrips: [UUID!]
    " Include only charges with a missing counterparty: a transaction without a business, or a document without a creditor / debtor "
    withMissingCounterparty: Boolean
    " Include only charges with the 'Invoice-Payment currency difference' switch on: main documents in one currency, paid by main transactions in another "
    withInvoicePaymentCurrencyDiff: Boolean
    accountantStatus: [AccountantStatus!]
  }

  " filter charges by income / expense flow "
  enum ChargeFilterType {
    ALL
    INCOME
    EXPENSE
  }

  " input variables for sorting charges "
  input ChargeSortBy {
    field: ChargeSortByField!
    asc: Boolean
  }

  " fields that can be used to sort charges "
  enum ChargeSortByField {
    DATE
    AMOUNT
    ABS_AMOUNT
  }

  " response for paginated charges "
  type PaginatedCharges {
    nodes: [Charge!]!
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

  " input variables for updateCharge "
  input UpdateChargeInput {
    type: ChargeType
    isDecreasedVAT: Boolean
    isInvoicePaymentDifferentCurrency: Boolean
    " user custom description "
    userDescription: String
    defaultTaxCategoryID: UUID
    businessTripID: UUID
    yearsOfRelevance: [YearOfRelevanceInput!]
    optionalVAT: Boolean
    optionalDocuments: Boolean
  }

  " one charge's new values for updateChargesFields; an omitted or null field is left as it is "
  input ChargeFieldsUpdateInput {
    chargeId: UUID!
    " user custom description "
    userDescription: String
    type: ChargeType
  }

  " input variables for charge spread "
  input YearOfRelevanceInput {
    year: TimelessDate!
    amount: Float
  }

  " result type for updateCharge "
  union UpdateChargeResult = UpdateChargeSuccessfulResult | CommonError

  " result type for batchUpdateCharges "
  union BatchUpdateChargesResult = BatchUpdateChargesSuccessfulResult | CommonError

  " successful result type for updateCharge "
  type UpdateChargeSuccessfulResult {
    charge: Charge!
  }

  " successful result type for batchUpdateCharges "
  type BatchUpdateChargesSuccessfulResult {
    charges: [Charge!]!
  }

  " result type for mergeCharge "
  union MergeChargeResult = MergeChargeSuccessfulResult | CommonError

  " successful result type for mergeCharge "
  type MergeChargeSuccessfulResult {
    charge: Charge!
  }

  " represent charge's metadata"
  type ChargeMetadata {
    " when the initial charge was created from the first event we found "
    createdAt: DateTime!
    " when the charge was last updated "
    updatedAt: DateTime!
    invoicesCount: Int!
    receiptsCount: Int!
    documentsCount: Int!
    openDocuments: Boolean!
    transactionsCount: Int!
    optionalBusinesses: [String!]!
    ledgerCount: Int!
    miscExpensesCount: Int!
    invalidLedger: LedgerValidationStatus!
  }

  " represent charge's metadata ledger validation status "
  enum LedgerValidationStatus {
    VALID
    INVALID
    DIFF
  }

  extend interface Document {
    charge: Charge
  }

  extend interface FinancialDocument {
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

  extend interface FinancialAccount {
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
    charges(filter: ChargeFilter, page: Int = 1, limit: Int = 999999): PaginatedCharges!
  }

  " charge spread type "
  type YearOfRelevance {
    year: String!
    amount: Float
  }
`;
