import { buildSchema, isObjectType, type GraphQLSchema } from 'graphql';
import { agentDirectiveOfMutation } from '../../src/agent-directive.js';
import type { FieldVisibility } from '../../src/schema-search/graph.js';

/**
 * A small accounting schema for the schema-search and agent-plugin tests. It is shaped like the
 * real one (charges, documents, businesses, ledger, reports) so natural-language intents have
 * something to find, and it carries the awkward cases a slice has to survive:
 *
 * - interfaces implementing interfaces, implementers that add arguments (`Business.charges`,
 *   `Invoice.file`) or narrow a return type (`Invoice.issuer`, `BusinessTripFlightExpense.receipt`)
 * - unions, among them result unions with an error member
 * - input types nested deeper than a slice shows in full, a recursive one, a `@oneOf` one
 * - a type and an input type with more fields than the field cap, the input type with a required
 *   field past it
 * - a type whose fields are all deprecated, a deprecated field, enum value and root field, a
 *   deprecated input field and argument
 * - descriptions with quotes in them, at the end too
 * - mutations marked `@agent`, `@agent(destructive: true)`, `@agent(external: true)`, and three
 *   unmarked ones with types that only they reach
 * - a repeatable directive, and one whose argument is an enum nothing else uses
 */

const columns = (count: number, line: (n: string) => string) =>
  Array.from({ length: count }, (_, index) => line(String(index + 1).padStart(2, '0'))).join('\n');

export const FIXTURE_SDL = /* GraphQL */ `
  """
  Marks a mutation as available to AI agents.
  """
  directive @agent(destructive: Boolean! = false, external: Boolean! = false) on FIELD_DEFINITION

  "Runs the mutation and rolls every change back."
  directive @dryRun on MUTATION

  "Makes the mutation operation all-or-nothing."
  directive @atomic on MUTATION

  directive @requiresAuth on FIELD_DEFINITION

  "A label. May be applied more than once."
  directive @label(name: String!) repeatable on FIELD_DEFINITION

  directive @access(level: AccessLevel! = MEMBER) on FIELD_DEFINITION

  "Used by the @access directive only: no field takes or returns it."
  enum AccessLevel {
    MEMBER
    ADMIN
  }

  "A calendar date, formatted YYYY-MM-DD."
  scalar TimelessDate

  "A UUID string."
  scalar UUID

  "ISO currency of an amount."
  enum Currency {
    "Israeli new shekel."
    ILS
    USD
    EUR
    GBP @deprecated(reason: "No longer supported.")
  }

  "An amount of money in one currency."
  type Money {
    raw: Float!
    formatted: String!
    currency: Currency!
  }

  "Anything addressable by id."
  interface Node {
    id: UUID!
  }

  "A party money moves to or from: a business or a tax category."
  interface FinancialEntity implements Node {
    id: UUID!
    name: String!
    "Charges this entity took part in."
    charges(filters: ChargeFilter, limit: Int = 10): [Charge!]!
  }

  "A business the user trades with: a supplier, a customer or a bank."
  type Business implements FinancialEntity & Node {
    id: UUID!
    name: String!
    charges(filters: ChargeFilter, limit: Int = 10, includeArchived: Boolean = false): [Charge!]!
    country: Country
    taxId: String
    "Email addresses invoices arrive from."
    emails: [String!]!
    parent: Business
  }

  "A bookkeeping category that taxes are reported under."
  type TaxCategory implements FinancialEntity & Node {
    id: UUID!
    name: String!
    charges(filters: ChargeFilter, limit: Int = 10): [Charge!]!
    code: Int
  }

  type Country {
    code: String!
    name: String!
  }

  """
  A charge: one economic event (a purchase, a salary, a transfer). It groups the bank
  transactions, documents and ledger records that belong to it. Filter charges by "tags" or by
  status, for example "food"
  """
  type Charge implements Node {
    id: UUID!
    "Free-text note the user wrote about the charge."
    userDescription: String
    "Total of the charge's transactions."
    totalAmount: Money
    "Processing state. One of \\"PENDING\\" or \\"DONE\\""
    status: ChargeStatus!
    """
    Labels the user attached, such as "food" or "travel"
    """
    tags: [Tag!]!
    "Bank and card transactions that belong to this charge."
    transactions(first: Int = 20): [Transaction!]!
    "Invoices, receipts and other documents attached to this charge."
    documents: [Document!]!
    "The other side of the charge: who was paid, or who paid."
    counterparty: FinancialEntity
    "Double-entry bookkeeping records generated for the charge."
    ledger: Ledger!
    "What is still missing before the charge is complete."
    missingInfo: [MissingChargeInfo!]!
    owner: Business!
    oldTags: [String!] @deprecated(reason: "Use tags.")
    validation(strict: Boolean = false, rules: [ValidationRule!]): ChargeValidation
  }

  "Processing state of a charge."
  enum ChargeStatus {
    "Waiting for documents or transactions."
    PENDING
    """
    Complete. Shown as "done"
    """
    DONE
  }

  "What a charge can be missing."
  enum MissingChargeInfo {
    DOCUMENTS
    TRANSACTIONS
    TAGS
    COUNTERPARTY
    DESCRIPTION
  }

  type ChargeValidation {
    isValid: Boolean!
    problems: [String!]!
  }

  enum ValidationRule {
    BALANCE
    DOCUMENTS
  }

  "A label on a charge."
  type Tag {
    name: String!
    parent: Tag
  }

  "One movement of money in a bank account or on a card."
  type Transaction implements Node {
    id: UUID!
    amount: Money!
    eventDate: TimelessDate!
    "Bank or card account the money moved through."
    account: FinancialAccount!
    charge: Charge!
    sourceDescription: String
    direction: TransactionDirection!
  }

  enum TransactionDirection {
    DEBIT
    CREDIT
  }

  "A bank account, a credit card or a crypto wallet."
  type FinancialAccount {
    id: UUID!
    name: String!
    number: String!
    currency: Currency!
    type: FinancialAccountType!
  }

  enum FinancialAccountType {
    BANK_ACCOUNT
    CREDIT_CARD
    CRYPTO_WALLET
  }

  "A file attached to a charge: an invoice, a receipt or a statement."
  interface Document implements Node {
    id: UUID!
    "The charge this document belongs to."
    charge: Charge
    "Who issued the document."
    issuer: FinancialEntity
    "Link to the file, in the requested format."
    file(format: FileFormat = PDF): String
    documentType: DocumentType!
  }

  enum FileFormat {
    PDF
    PNG
  }

  enum DocumentType {
    INVOICE
    RECEIPT
    OTHER
  }

  "A tax invoice."
  type Invoice implements Document & Node {
    id: UUID!
    charge: Charge
    issuer: Business
    file(format: FileFormat = PDF, watermark: Boolean = false): String
    documentType: DocumentType!
    serialNumber: String
    vat: Money
    total: Money
  }

  type Receipt implements Document & Node {
    id: UUID!
    charge: Charge
    issuer: FinancialEntity
    file(format: FileFormat = PDF): String
    documentType: DocumentType!
    paidAt: TimelessDate
  }

  "The bookkeeping view of a charge."
  type Ledger {
    records: [LedgerRecord!]!
    balance: LedgerBalance
  }

  type LedgerBalance {
    isBalanced: Boolean!
    unbalancedEntities: [FinancialEntity!]!
  }

  "One double-entry ledger record: a debit account, a credit account and an amount."
  type LedgerRecord implements Node {
    id: UUID!
    debitAccount: FinancialEntity
    creditAccount: FinancialEntity
    amount: Money!
    invoiceDate: TimelessDate!
    description: String
    reference: String
  }

  type PaginatedCharges {
    nodes: [Charge!]!
    pageInfo: PageInfo!
  }

  type PageInfo {
    totalPages: Int!
    currentPage: Int!
  }

  "Value-added tax report of one month: income, expenses and the amount due."
  type VatReport {
    income: [VatReportRecord!]!
    expenses: [VatReportRecord!]!
    missingInfo: [Charge!]!
    totalDue: Money!
  }

  type VatReportRecord {
    charge: Charge!
    business: Business
    vatNumber: String
    amount: Money!
    vat: Money
  }

  "A monthly salary record of one employee."
  type Salary {
    month: String!
    employee: Employee!
    directAmount: Money!
    baseAmount: Money
    charge: Charge
  }

  type Employee {
    id: UUID!
    name: String!
    startDate: TimelessDate
  }

  "A trip employees took for work, with what was spent on it."
  type BusinessTrip implements Node {
    id: UUID!
    name: String!
    destination: Country
    expenses: [BusinessTripExpense!]!
    attendees: [Employee!]!
  }

  "An expense of a business trip: a flight, a hotel or a car rental"
  interface BusinessTripExpense {
    id: UUID!
    amount: Money
    payedByEmployee: Boolean
    "The document that proves the expense."
    receipt: Document
  }

  type BusinessTripFlightExpense implements BusinessTripExpense {
    id: UUID!
    amount: Money
    payedByEmployee: Boolean
    receipt: Invoice
    path: [String!]
    class: FlightClass
  }

  enum FlightClass {
    ECONOMY
    BUSINESS
  }

  type BusinessTripAccommodationExpense implements BusinessTripExpense {
    id: UUID!
    amount: Money
    payedByEmployee: Boolean
    receipt: Receipt
    nights: Int
    country: Country
  }

  "A report with more columns than a slice shows."
  type WideReport {
    id: UUID!
${columns(70, n => `    column${n}: Float`)}
    owner: Business
    related: [Charge!]!
    generatedAt: TimelessDate
  }

  input WideReportOptions {
${columns(65, n => `    option${n}: Boolean`)}
    "Required, and past the field cap of a slice."
    currency: Currency!
  }

  "Kept for old clients."
  type LegacySummary {
    total: Float @deprecated(reason: "Use wideReport.")
    count: Int @deprecated(reason: "Use wideReport.")
  }

  "What allCharges can be narrowed down by."
  input ChargeFilter {
    "Only charges carrying one of these tag names."
    byTags: [String!]
    "Only charges of these businesses."
    byBusinesses: [UUID!]
    fromDate: TimelessDate
    toDate: TimelessDate
    status: ChargeStatus
    "Only charges with missing documents, transactions or other information."
    withMissingInfo: Boolean = false
    sortBy: ChargeSortInput = { field: DATE }
    amount: AmountRangeInput
    "All of these must hold as well."
    and: [ChargeFilter!]
  }

  input ChargeSortInput {
    field: ChargeSortField! = DATE
    descending: Boolean = true
  }

  enum ChargeSortField {
    DATE
    AMOUNT
  }

  input AmountRangeInput {
    min: MoneyInput
    max: MoneyInput
  }

  input MoneyInput {
    raw: Float!
    currency: Currency! = ILS
    rounding: RoundingInput
  }

  input RoundingInput {
    mode: RoundingMode
    precision: PrecisionInput!
    note: String
  }

  enum RoundingMode {
    UP
    DOWN
  }

  input PrecisionInput {
    digits: Int
    unit: PrecisionUnit
  }

  enum PrecisionUnit {
    UNIT
    CENT
  }

  "Names one charge, by exactly one of its keys."
  input ChargeRef @oneOf {
    id: UUID
    reference: String
  }

  union SearchResult = Charge | Business | Invoice

  type Query {
    "One charge by its id."
    charge(chargeId: UUID!): Charge
    """
    All charges of the business, newest first. Filter by tags, dates, status or missing
    information with the filters argument.
    """
    allCharges(
      "Narrows the list down."
      filters: ChargeFilter
      page: Int = 1
      limit: Int = 50
    ): PaginatedCharges!
    chargesByIDs(chargeIDs: [UUID!]!): [Charge!]!
    chargeByRef(ref: ChargeRef!): Charge
    "One document by its id: an invoice or a receipt."
    document(documentId: UUID!): Document
    "Free-text search over charges, businesses and invoices."
    search(text: String!, limit: Int = 10): [SearchResult!]!
    "All businesses the user trades with, optionally by name."
    allBusinesses(
      name: String
      legacyName: String @deprecated(reason: "Use name.")
    ): [Business!]!
    financialEntity(id: UUID!): FinancialEntity
    "The exchange rate between two currencies on a date."
    exchangeRate(date: TimelessDate!, from: Currency!, to: Currency = ILS): Float
    "The VAT report of one month."
    vatReport(monthDate: TimelessDate!): VatReport!
    "Ledger records of one charge."
    ledgerRecords(chargeId: UUID!): [LedgerRecord!]!
    "Salary records of a month."
    salaryRecords(month: String!, employeeIds: [UUID!]): [Salary!]!
    "Business trips and their expenses."
    allBusinessTrips: [BusinessTrip!]!
    "Bank and card transactions between two dates."
    transactionsByDate(
      fromDate: TimelessDate!
      toDate: TimelessDate!
      accountIds: [UUID!]
    ): [Transaction!]!
    wideReport(options: WideReportOptions): WideReport!
    legacySummary: LegacySummary
    node(id: UUID!): Node
    oldCharges: [Charge!]! @deprecated(reason: "Use allCharges.")
    labelled: String @label(name: "a") @label(name: "b")
    guarded: String @access(level: ADMIN)
  }

  input UpdateChargeInput {
    userDescription: String
    tags: [String!]
    counterpartyId: UUID
    ref: ChargeRef
    "Ignored: nothing reads it."
    legacyNote: String @deprecated(reason: "Ignored. Use userDescription.")
  }

  interface Error {
    message: String!
  }

  "An error returned as data instead of thrown."
  type CommonError implements Error {
    message: String!
  }

  union UpdateChargeResult = Charge | CommonError

  union UploadDocumentResult = Invoice | Receipt | CommonError

  input FileUploadInput {
    name: String!
    base64: String!
  }

  input MergeOptionsInput {
    strategy: MergeStrategy! = KEEP_TARGET
    keepHistory: Boolean
  }

  enum MergeStrategy {
    KEEP_TARGET
    KEEP_NEWEST
  }

  input RotateApiKeyInput {
    name: String!
    scope: ApiKeyScope
  }

  enum ApiKeyScope {
    READ
    WRITE
  }

  "A secret that lets a program act for a business."
  type ApiKey {
    id: UUID!
    secret: String!
    scope: ApiKeyScope
    audit: [ApiKeyAuditEntry!]!
  }

  type ApiKeyAuditEntry {
    at: String!
    action: String!
  }

  enum FeatureFlag {
    NEW_LEDGER
    BETA_REPORTS
  }

  type Mutation {
    "Update a charge: its description, tags and counterparty."
    updateCharge(chargeId: UUID!, fields: UpdateChargeInput!): UpdateChargeResult! @agent
    "Replace the tags of a charge."
    updateChargeTags(chargeId: UUID!, tags: [String!]!): Charge! @requiresAuth @agent
    "Delete a charge and everything attached to it. Cannot be undone."
    deleteCharge(chargeId: UUID!): Boolean! @agent(destructive: true)
    "Upload an invoice or a receipt file and attach it to a charge."
    uploadDocument(file: FileUploadInput!, chargeId: UUID): UploadDocumentResult!
      @agent(external: true)
    "Merge several businesses into one. Platform operators only."
    mergeBusinesses(targetId: UUID!, sourceIds: [UUID!]!, options: MergeOptionsInput): Business!
    "Create a new API key and revoke the old one."
    rotateApiKey(input: RotateApiKeyInput!): ApiKey!
    setFeatureFlag(flag: FeatureFlag!, enabled: Boolean!): Boolean!
  }
`;

/** Mutations without `@agent`: search must never show them. */
export const HIDDEN_MUTATIONS = ['mergeBusinesses', 'rotateApiKey', 'setFeatureFlag'] as const;

/** Mutations with `@agent`, whatever its arguments. */
export const AGENT_MUTATIONS = [
  'updateCharge',
  'updateChargeTags',
  'deleteCharge',
  'uploadDocument',
] as const;

/** Types that only the hidden mutations take or return. */
export const HIDDEN_ONLY_TYPES = [
  'MergeOptionsInput',
  'MergeStrategy',
  'RotateApiKeyInput',
  'ApiKeyScope',
  'ApiKey',
  'ApiKeyAuditEntry',
  'FeatureFlag',
] as const;

/** A type no field takes or returns at all (a directive argument's type). */
export const UNREACHABLE_TYPES = ['AccessLevel'] as const;

export function buildFixtureSchema(): GraphQLSchema {
  return buildSchema(FIXTURE_SDL);
}

/** A root field resolver of the executable fixture: the field's arguments and the context. */
export type FixtureResolver = (args: Record<string, unknown>, context: unknown) => unknown;

/**
 * The fixture schema with resolvers on the root fields named, for the plugin tests that run
 * operations through a server. Every other field resolves by property, as graphql-js does by
 * default, and an object returned for a union or an interface names its type with `__typename`.
 */
export function buildExecutableFixtureSchema(
  resolvers: Partial<Record<'Query' | 'Mutation', Record<string, FixtureResolver>>>,
): GraphQLSchema {
  const schema = buildFixtureSchema();
  for (const [typeName, fields] of Object.entries(resolvers)) {
    const type = schema.getType(typeName);
    if (!isObjectType(type)) {
      throw new Error(`The fixture schema has no object type ${typeName}`);
    }
    for (const [fieldName, resolver] of Object.entries(fields)) {
      const field = type.getFields()[fieldName];
      if (!field) {
        throw new Error(`The fixture schema has no field ${typeName}.${fieldName}`);
      }
      field.resolve = (_source, args, context) => resolver(args, context);
    }
  }
  return schema;
}

/** The production rule: every query, and the mutations marked `@agent`. */
export function agentVisibility(schema: GraphQLSchema): FieldVisibility {
  const mutationTypeName = schema.getMutationType()?.name;
  return ({ typeName, fieldName }) =>
    typeName !== mutationTypeName || !!agentDirectiveOfMutation(schema, fieldName);
}
