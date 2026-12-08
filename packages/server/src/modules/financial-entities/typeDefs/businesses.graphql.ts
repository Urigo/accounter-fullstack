import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    business(id: UUID!): Business! @requiresAuth
    businesses(ids: [UUID!]!): [Business!]! @requiresAuth
    allBusinesses(
      page: Int
      limit: Int
      " filters applied before paging "
      filters: BusinessFilter
    ): PaginatedBusinesses @requiresAuth
  }

  " filters for the businesses directory. Omitted fields don't filter; set fields are AND-ed "
  input BusinessFilter {
    " case-insensitive substring of the business name or Hebrew name "
    name: String
    " businesses linked to any of these tax categories (OR-ed with withoutTaxCategory) "
    taxCategoryIds: [UUID!]
    " true: also match businesses with no linked tax category (OR-ed with taxCategoryIds) "
    withoutTaxCategory: Boolean
    " businesses under any of these sort code keys (OR-ed with withoutSortCode) "
    sortCodes: [Int!]
    " true: also match businesses with no sort code (OR-ed with sortCodes) "
    withoutSortCode: Boolean
    " businesses located in any of these countries "
    countries: [CountryCode!]
    " narrow to businesses that are (true) or are not (false) clients; omit for both "
    isClient: Boolean
    " narrow to active (true) or inactive (false) businesses; omit for both "
    isActive: Boolean
    " narrow to admin (true) or non-admin (false) businesses; omit for both "
    isAdmin: Boolean
  }

  " represent a financial entity of any type that may hold financial accounts (company, business, individual) "
  interface Business implements FinancialEntity {
    id: UUID!
    ownerId: UUID
    name: String!

    pcn874RecordType: Pcn874RecordType
    irsCode: Int
    isActive: Boolean!
    createdAt: DateTime!
    updatedAt: DateTime!
  }

  " response for paginated Financial Entities "
  type PaginatedBusinesses {
    nodes: [Business!]!
    pageInfo: PageInfo!
  }

  " Financial entity, identifier by ID, can be a company or individual "
  type LtdFinancialEntity implements FinancialEntity & Business {
    id: UUID!
    ownerId: UUID
    country: Country!
    governmentId: String
    name: String!
    address: String
    city: String
    zipCode: String

    hebrewName: String
    email: String
    website: String
    phoneNumber: String
    exemptDealer: Boolean
    optionalVAT: Boolean

    suggestions: Suggestions

    pcn874RecordType: Pcn874RecordType
    irsCode: Int
    isActive: Boolean!
    isReceiptEnough: Boolean
    isDocumentsOptional: Boolean
    createdAt: DateTime!
    updatedAt: DateTime!
  }

  " input for business suggestions "
  type Suggestions {
    phrases: [String!]!
    tags: [Tag!]!
    description: String
    emails: [String!]
    emailListener: SuggestionsEmailListenerConfig
    priority: Int
    " rules that suggest this business for a transaction when all of their conditions hold "
    transactionRules: [SuggestionTransactionRule!]!
  }

  " a rule that suggests a business for a transaction when every condition it sets holds "
  type SuggestionTransactionRule {
    " every phrase must be in the transaction description "
    phrases: [String!]
    " the exact signed amount, negative for money that left the account "
    amount: Float
    " the transaction source, e.g. POALIM or ETHERSCAN "
    sourceOrigin: String
    direction: SuggestionTransactionDirection
  }

  " whether money came into the account or left it "
  enum SuggestionTransactionDirection {
    INCOME
    EXPENSE
  }

  " business suggestions email listener config "
  type SuggestionsEmailListenerConfig {
    internalEmailLinks: [String!]
    emailBody: Boolean
    attachments: [EmailAttachmentType!]
  }
  " types of email attachments that can be parsed "
  enum EmailAttachmentType {
    PDF
    PNG
    JPEG
  }

  " Financial entity, identifier by ID, represents an actual person "
  type PersonalFinancialEntity implements FinancialEntity & Business {
    id: UUID!
    ownerId: UUID
    name: String!
    email: String!

    pcn874RecordType: Pcn874RecordType
    irsCode: Int
    isActive: Boolean!
    createdAt: DateTime!
    updatedAt: DateTime!
  }

  extend type Mutation {
    updateBusiness(
      businessId: UUID!
      ownerId: UUID!
      fields: UpdateBusinessInput!
    ): UpdateBusinessResponse!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    insertNewBusiness(fields: InsertNewBusinessInput!): UpdateBusinessResponse!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    mergeBusinesses(targetBusinessId: UUID!, businessIdsToMerge: [UUID!]!): Business!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    deleteBusiness(businessId: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    batchUpdateBusinesses(businessIds: [UUID!]!, fields: BatchUpdateBusinessInput!): [Business!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    batchGenerateBusinessesOutOfTransactions: [Business!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " result type for updateBusiness "
  union UpdateBusinessResponse = LtdFinancialEntity | CommonError

  " input for updateBusiness "
  input UpdateBusinessInput {
    name: String
    sortCode: Int

    country: CountryCode
    hebrewName: String
    address: String
    city: String
    zipCode: String
    email: String
    website: String
    phoneNumber: String
    governmentId: String
    taxCategory: UUID
    exemptDealer: Boolean
    suggestions: SuggestionsInput
    optionalVAT: Boolean
    isReceiptEnough: Boolean
    isDocumentsOptional: Boolean

    pcn874RecordType: Pcn874RecordType
    irsCode: Int
    isActive: Boolean
  }

  " input for insertNewBusiness "
  input InsertNewBusinessInput {
    name: String!
    sortCode: Int

    country: CountryCode
    hebrewName: String
    address: String
    city: String
    zipCode: String
    email: String
    website: String
    phoneNumber: String
    governmentId: String
    taxCategory: UUID
    exemptDealer: Boolean
    suggestions: SuggestionsInput
    optionalVAT: Boolean
    isReceiptEnough: Boolean
    isDocumentsOptional: Boolean
    pcn874RecordType: Pcn874RecordType
    irsCode: Int
    isActive: Boolean
  }

  " input for batchUpdateBusinesses: the subset of business fields that is safe to apply to many businesses at once "
  input BatchUpdateBusinessInput {
    country: CountryCode
    city: String
    zipCode: String
    sortCode: Int
    taxCategory: UUID
    irsCode: Int
    pcn874RecordType: Pcn874RecordType
    suggestions: SuggestionsInput
    exemptDealer: Boolean
    optionalVAT: Boolean
    isReceiptEnough: Boolean
    isDocumentsOptional: Boolean
    isActive: Boolean
  }

  " input for business suggestions "
  input SuggestionsInput {
    phrases: [String!]
    tags: [TagInput!]
    description: String
    emails: [String!]
    emailListener: SuggestionsEmailListenerConfigInput
    priority: Int
    " replaces the business's transaction rules "
    transactionRules: [SuggestionTransactionRuleInput!]
  }

  " input for a rule that suggests a business for a transaction; set at least phrases, an amount or a source origin "
  input SuggestionTransactionRuleInput {
    phrases: [String!]
    amount: Float
    sourceOrigin: String
    direction: SuggestionTransactionDirection
  }

  " input for business suggestions email listener config "
  input SuggestionsEmailListenerConfigInput {
    internalEmailLinks: [String!]
    emailBody: Boolean
    attachments: [EmailAttachmentType!]
  }

  extend interface Charge {
    " the financial entity that created the charge "
    owner: Business!
  }

  extend type CommonCharge {
    owner: Business!
  }

  extend type FinancialCharge {
    owner: Business!
  }

  extend type ConversionCharge {
    owner: Business!
  }

  extend type SalaryCharge {
    owner: Business!
  }

  extend type InternalTransferCharge {
    owner: Business!
  }

  extend type DividendCharge {
    owner: Business!
  }

  extend type BusinessTripCharge {
    owner: Business!
  }

  extend type MonthlyVatCharge {
    owner: Business!
  }

  extend type BankDepositCharge {
    owner: Business!
  }

  extend type ForeignSecuritiesCharge {
    owner: Business!
  }

  extend type CreditcardBankCharge {
    owner: Business!
  }
`;
