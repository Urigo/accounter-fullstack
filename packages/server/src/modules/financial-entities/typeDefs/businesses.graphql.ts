import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " One business by id: one of your own businesses or a counterparty (supplier, customer, employee, institution). Errors with code NOT_FOUND when no business with this id is visible to the caller. Use allBusinesses to find a business by name, tax category, sort code or country. "
    business(id: UUID!): Business! @requiresAuth
    " Several businesses by id, returned in the order of ids. Errors, naming the missing ids, when any of them is not found. "
    businesses(" ids of the businesses to load " ids: [UUID!]!): [Business!]! @requiresAuth
    " The business directory: your own businesses and every counterparty (suppliers, customers), sorted by name, case-insensitive. Filters are applied before paging, so pageInfo counts the filtered set. Without limit all matches come back as a single page. "
    allBusinesses(
      " zero-based page index, default 0. Only used together with limit "
      page: Int
      " page size. Omit to get every match in one page "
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
    " businesses used in this calendar year: a debit or credit entity of a ledger record whose invoice date falls in the year, as the yearly reports count it "
    usedInYear: Int
  }

  " A real party: a company, sole trader or individual. Your own businesses and every counterparty (supplier, customer) alike. The server always resolves it to LtdFinancialEntity "
  interface Business implements FinancialEntity & Node {
    " a UUID; also the id of the Node interface: the object can be fetched again with node(id:) "
    id: ID!
    " the owning business whose books this record belongs to "
    ownerId: UUID
    name: String!

    " PCN874 record type forced for this business in the VAT report; null lets the report derive it "
    pcn874RecordType: Pcn874RecordType
    " how this business is related to the owner, for the Form 973 R&D classification; UNRELATED when no relation is recorded "
    relatedPartyRelation: RelatedPartyRelation!
    " what the business is in the owner's R&D, for the Form 973 R&D classification; DEFAULT lets the report derive it: a business in a country other than the owner's, or a line under sort code 924, is a subcontractor, anything else is direct "
    rndRole: RndRole!
    " tax-authority reporting code the business rolls up into for statutory annual filings, when it overrides its sort code's default (sortCode.defaultIrsCode). Null when it has none of its own: the reports then use its sort code's default IRS code, which is the common case "
    irsCode: Int
    " false for a business marked as no longer in use; it stays in the directory "
    isActive: Boolean!
    createdAt: DateTime!
    updatedAt: DateTime!
  }

  " One page of the business directory, as returned by allBusinesses "
  type PaginatedBusinesses {
    " the businesses of this page, sorted by name "
    nodes: [Business!]!
    " paging figures of the whole filtered directory, not of this page "
    pageInfo: PageInfo!
  }

  " A business with its tax identifiers, contact details and the flags that drive charge validation. The only concrete type the server returns for Business "
  type LtdFinancialEntity implements FinancialEntity & Business & Node {
    " a UUID; also the id of the Node interface: the object can be fetched again with node(id:) "
    id: ID!
    " the owning business whose books this record belongs to "
    ownerId: UUID
    " country the business is located in. Compared with the owner's locality to decide whether VAT applies to its charges "
    country: Country!
    " tax or VAT registration number of the business "
    governmentId: String
    name: String!
    " street address; the Hebrew address is returned when no other address is stored "
    address: String
    city: String
    zipCode: String

    " name of the business in Hebrew "
    hebrewName: String
    email: String
    website: String
    phoneNumber: String
    " true for a VAT-exempt dealer: missing VAT on its documents is not flagged in charge validation "
    exemptDealer: Boolean
    " true when documents of this business may or may not carry VAT: missing VAT is not flagged in charge validation "
    optionalVAT: Boolean

    " hints used to recognise this business in bank transactions and incoming emails and to prefill its charges. Null when the stored data cannot be read "
    suggestions: Suggestions

    " PCN874 record type forced for this business in the VAT report; null lets the report derive it "
    pcn874RecordType: Pcn874RecordType
    " how this business is related to the owner, for the Form 973 R&D classification; UNRELATED when no relation is recorded "
    relatedPartyRelation: RelatedPartyRelation!
    " what the business is in the owner's R&D, for the Form 973 R&D classification; DEFAULT lets the report derive it: a business in a country other than the owner's, or a line under sort code 924, is a subcontractor, anything else is direct "
    rndRole: RndRole!
    " tax-authority reporting code the business rolls up into for statutory annual filings, when it overrides its sort code's default (sortCode.defaultIrsCode). Null when it has none of its own: the reports then use its sort code's default IRS code, which is the common case "
    irsCode: Int
    " false for a business marked as no longer in use; it stays in the directory "
    isActive: Boolean!
    " true when a receipt without an invoice is enough documentation for charges of this business "
    isReceiptEnough: Boolean
    " true when charges of this business need no documents at all in charge validation "
    isDocumentsOptional: Boolean
    createdAt: DateTime!
    updatedAt: DateTime!
  }

  " Hints attached to a business: how to recognise it in bank transactions and emails, and what to prefill on its charges "
  type Suggestions {
    " text fragments matched as case-sensitive substrings of a bank transaction's source description to suggest this business as the counterparty "
    phrases: [String!]!
    " tags suggested for charges of this business "
    tags: [Tag!]!
    " description suggested for charges of this business "
    description: String
    " sender addresses, or wildcard patterns such as *@domain, that identify incoming emails of this business; matched case-insensitively "
    emails: [String!]
    " how incoming emails of this business are turned into documents "
    emailListener: SuggestionsEmailListenerConfig
    " when several businesses match the same transaction the higher priority wins; unset counts as 0 "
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

  " How incoming emails of a business are turned into documents "
  type SuggestionsEmailListenerConfig {
    " link patterns to look for in the email body; the documents behind matching links are fetched "
    internalEmailLinks: [String!]
    " true: the email body itself is rendered to a PDF document "
    emailBody: Boolean
    " attachment types to keep as documents; every type is kept when unset "
    attachments: [EmailAttachmentType!]
  }
  " types of email attachments that can be parsed "
  enum EmailAttachmentType {
    PDF
    PNG
    JPEG
  }

  " A business that is a private person. Declared in the schema but not returned today: every business resolves to LtdFinancialEntity "
  type PersonalFinancialEntity implements FinancialEntity & Business & Node {
    " a UUID; also the id of the Node interface: the object can be fetched again with node(id:) "
    id: ID!
    " the owning business whose books this record belongs to "
    ownerId: UUID
    name: String!
    email: String!

    " PCN874 record type forced for this business in the VAT report; null lets the report derive it "
    pcn874RecordType: Pcn874RecordType
    " how this business is related to the owner, for the Form 973 R&D classification; UNRELATED when no relation is recorded "
    relatedPartyRelation: RelatedPartyRelation!
    " what the business is in the owner's R&D, for the Form 973 R&D classification; DEFAULT lets the report derive it: a business in a country other than the owner's, or a line under sort code 924, is a subcontractor, anything else is direct "
    rndRole: RndRole!
    " tax-authority reporting code the business rolls up into for statutory annual filings, when it overrides its sort code's default (sortCode.defaultIrsCode). Null when it has none of its own: the reports then use its sort code's default IRS code, which is the common case "
    irsCode: Int
    " false for a business marked as no longer in use; it stays in the directory "
    isActive: Boolean!
    createdAt: DateTime!
    updatedAt: DateTime!
  }

  extend type Mutation {
    " Update a business: name and contact details, VAT and document flags, sort code, IRS code, default tax category and matching suggestions. Fields that are omitted or null keep their value, so a field cannot be cleared here, except irsCode (null clears it, so the business follows its sort code's default IRS code), relatedPartyRelation (UNRELATED clears it) and rndRole (DEFAULT clears it); the lists inside suggestions replace the stored lists. When the business is a client linked to Green Invoice, the change is also pushed to the Green Invoice customer. The steps are separate writes: when CommonError is returned, earlier steps may already be saved. "
    updateBusiness(
      " the business to update "
      businessId: UUID!
      " your own business id (the owner of the books, not the business being updated); required, but read only when fields.taxCategory is passed. The default tax category is stored per owning business, so this says whose books the default is for: a businessId of userContext.memberships. With another owner's id an existing default is silently left unchanged "
      ownerId: UUID!
      fields: UpdateBusinessInput!
    ): UpdateBusinessResponse!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(external: true)
    " Create a business (a supplier, customer or other counterparty) owned by the caller's business. fields.country is required at run time although the schema allows null. The business and its default tax category link are created in one transaction; a failure returns CommonError and creates nothing. Does not make the business a client: use insertClient for that. "
    insertNewBusiness(fields: InsertNewBusinessInput!): UpdateBusinessResponse!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Merge duplicate businesses into one. Everything that references a merged business (bank transactions, documents, ledger records, misc expenses, salaries, business trips, dividends, its client record) is re-pointed to the target, the merged businesses' suggestion phrases are added to the target, and the merged businesses are deleted. Cannot be undone. Refused with code LEDGER_LOCK_ERROR when a merged business has locked ledger records (dated on or before the ledger lock date, or flagged as locked), because the merge would rewrite them: keep that business as the target instead; the records of the target are not touched. The merge is one transaction: when it fails or is refused, nothing is changed. An owner business cannot be merged into another one. Returns the target business after the merge. "
    mergeBusinesses(
      " the business that is kept and receives the records "
      targetBusinessId: UUID!
      " the duplicates to fold into the target; they are deleted "
      businessIdsToMerge: [UUID!]!
    ): Business!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Delete a business from the directory, together with its client record, its default tax category link and its unbalanced-ledger and balance-cancellation entries on charges. Refused when the business is an employee, a pension or training fund, a business trip attendee or a dividend recipient, and fails while records such as bank transactions still reference it. Returns true. To fold a duplicate into another business and keep its records, use mergeBusinesses. "
    deleteBusiness(businessId: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Apply the same field changes to several businesses, one after the other, with the rules of updateBusiness: omitted or null fields keep their value (apart from irsCode, which null clears), the lists inside suggestions replace the stored lists, and Green Invoice is updated for linked clients. Not atomic: a failure throws and leaves the businesses before it updated. The one exception is a sort code or IRS code change that the ledger lock refuses (see fields.sortCode and fields.irsCode): it refuses the whole batch before anything is written, and names every business in the way. Returns the updated businesses in the order of businessIds. "
    batchUpdateBusinesses(
      " the businesses to update "
      businessIds: [UUID!]!
      fields: BatchUpdateBusinessInput!
    ): [Business!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(external: true)
    " Bulk helper for a new set of books: creates one business for every distinct bank transaction source description of the caller's business that matches no existing business, named after the description and carrying it as a suggestion phrase. Takes no arguments and can create many businesses in one call. Returns the businesses it created. "
    batchGenerateBusinessesOutOfTransactions: [Business!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " result of updateBusiness and insertNewBusiness: the saved business, or CommonError with the reason it failed "
  union UpdateBusinessResponse = LtdFinancialEntity | CommonError

  " input for updateBusiness. Every field is optional; an omitted or null field keeps its stored value "
  input UpdateBusinessInput {
    name: String
    " key of the sort code (chart-of-accounts group) the business is reported under. Moving the business to another sort code is refused (error code LEDGER_LOCK_CLASSIFICATION_ERROR) when the business has ledger records dated on or before the ledger lock date, because the reports of those closed years would change; the error says how far a person has to reopen the ledger first "
    sortCode: Int
    " tax year the sort code or IRS code change in this call starts from: the business keeps its earlier classification in the reports of the years before it. Use it for a business that really changed (under sort code 100 through 2024, under 200 from 2025 on): with 2025 here the 2024 reports stay as they were, and the ledger lock refuses the change only when a locked ledger record of the business has its invoice date in 2025 or later. Omit it for a correction that should apply to every year, which is refused when any locked record uses the business. Its balance at the end of the year before moves to the new line with it; no ledger entry is made "
    classificationFromYear: Int

    " country the business is located in "
    country: CountryCode
    " name of the business in Hebrew "
    hebrewName: String
    address: String
    city: String
    zipCode: String
    email: String
    website: String
    phoneNumber: String
    " tax or VAT registration number of the business "
    governmentId: String
    " id of the tax category that charges of this business post to by default; replaces the current default "
    taxCategory: UUID
    " true for a VAT-exempt dealer: missing VAT on its documents is not flagged "
    exemptDealer: Boolean
    " matching and prefill hints. Each list passed replaces the stored list; omitted parts are kept "
    suggestions: SuggestionsInput
    " true when documents of this business may or may not carry VAT "
    optionalVAT: Boolean
    " true when a receipt without an invoice is enough documentation for charges of this business "
    isReceiptEnough: Boolean
    " true when charges of this business need no documents at all "
    isDocumentsOptional: Boolean

    " PCN874 record type to force for this business in the VAT report "
    pcn874RecordType: Pcn874RecordType
    " how this business is related to the owner; UNRELATED clears the recorded relation, omitted keeps it "
    relatedPartyRelation: RelatedPartyRelation
    " what the business is in the owner's R&D; DEFAULT clears the recorded role, omitted keeps it "
    rndRole: RndRole
    " tax-authority reporting code for statutory annual filings, overriding the sort code's default IRS code. Set it only where the business differs from its sort code's default: a new code equal to that default is not stored, and the business follows its sort code instead (irsCode reads null), unless the default was another code in some tax year the change covers: then the code is stored, so that year reports it too. Null clears it, so the business follows its sort code's default; omitted keeps it. A change that moves the business to another line of the statutory reports (the code it has or inherits becomes another one) is refused (error code LEDGER_LOCK_CLASSIFICATION_ERROR) when the business has ledger records dated on or before the ledger lock date, because form 6111 of those closed years would change; the error says how far a person has to reopen the ledger first "
    irsCode: Int
    " false marks the business as no longer in use "
    isActive: Boolean
  }

  " How a business is related to the owner (Form 973 Part D). UNRELATED is stored as no relation "
  enum RelatedPartyRelation {
    UNRELATED
    PARENT
    SUBSIDIARY
    SISTER_COMPANY
    CONTROLLING_SHAREHOLDER
    RELATIVE
    OTHER
  }

  " What a business is in the owner's R&D (Form 973 Part D). DEFAULT is stored as no role: the report derives it from the business's country and the sort code of the line "
  enum RndRole {
    DEFAULT
    DIRECT
    KNOWLEDGE_ACQUISITION
    SUBCONTRACTOR
    LOANED_EMPLOYER
  }

  " input for insertNewBusiness "
  input InsertNewBusinessInput {
    name: String!
    " key of the sort code (chart-of-accounts group) the business is reported under "
    sortCode: Int

    " ISO 3166-1 alpha-3 code of the country the business is located in, such as ISR or USA; required at run time, with no default and no value for unknown. Creation fails with CommonError without it, or when the code is not in the countries table, so ask the user when it is not stated. It decides whether the business is local or foreign: a country other than the owner's (userContext.locality) lets a zero VAT on its documents pass charge validation "
    country: CountryCode
    " name of the business in Hebrew "
    hebrewName: String
    address: String
    city: String
    zipCode: String
    email: String
    website: String
    phoneNumber: String
    " tax or VAT registration number of the business "
    governmentId: String
    " id of the tax category that charges of this business post to by default "
    taxCategory: UUID
    " true for a VAT-exempt dealer: missing VAT on its documents is not flagged. Default false "
    exemptDealer: Boolean
    " matching and prefill hints for the new business "
    suggestions: SuggestionsInput
    " true when documents of this business may or may not carry VAT. Default false "
    optionalVAT: Boolean
    " true when a receipt without an invoice is enough documentation for charges of this business. Default false "
    isReceiptEnough: Boolean
    " true when charges of this business need no documents at all. Default false "
    isDocumentsOptional: Boolean
    " PCN874 record type to force for this business in the VAT report "
    pcn874RecordType: Pcn874RecordType
    " how this business is related to the owner (Form 973 R&D classification). Default UNRELATED "
    relatedPartyRelation: RelatedPartyRelation
    " what the business is in the owner's R&D (Form 973 R&D classification). Default DEFAULT: derived from the sort code and the country "
    rndRole: RndRole
    " tax-authority reporting code for statutory annual filings, overriding the sort code's default IRS code. Omit it (the common case) and the business follows the default IRS code of its sortCode. A code equal to that default is not stored: the business follows its sort code and irsCode reads null, unless the default was another code in some earlier tax year: then the code is stored "
    irsCode: Int
    " default true "
    isActive: Boolean
  }

  " input for batchUpdateBusinesses: the subset of business fields that is safe to apply to many businesses at once "
  input BatchUpdateBusinessInput {
    " country the businesses are located in "
    country: CountryCode
    city: String
    zipCode: String
    " key of the sort code (chart-of-accounts group) the businesses are reported under. Moving a business to another sort code is refused (error code LEDGER_LOCK_CLASSIFICATION_ERROR) when it has ledger records dated on or before the ledger lock date, because the reports of those closed years would change; the error says how far a person has to reopen the ledger first "
    sortCode: Int
    " tax year the sort code or IRS code change in this call starts from: each business keeps its earlier classification in the reports of the years before it. Use it for a business that really changed (under sort code 100 through 2024, under 200 from 2025 on): with 2025 here the 2024 reports stay as they were, and the ledger lock refuses the change only when a locked ledger record of a business has its invoice date in 2025 or later. Omit it for a correction that should apply to every year, which is refused when any locked record uses one of them. The balance of each at the end of the year before moves to the new line with it; no ledger entry is made "
    classificationFromYear: Int
    " id of the tax category that charges of these businesses post to by default; replaces the current default "
    taxCategory: UUID
    " tax-authority reporting code for statutory annual filings, overriding the sort code's default IRS code. Set it only where the business differs from its sort code's default: a new code equal to that default is not stored, and the business follows its sort code instead (irsCode reads null), unless the default was another code in some tax year the change covers: then the code is stored, so that year reports it too. Null clears it, so the business follows its sort code's default; omitted keeps it. A change that moves the business to another line of the statutory reports (the code it has or inherits becomes another one) is refused (error code LEDGER_LOCK_CLASSIFICATION_ERROR) when the business has ledger records dated on or before the ledger lock date, because form 6111 of those closed years would change; the error says how far a person has to reopen the ledger first "
    irsCode: Int
    " PCN874 record type to force for these businesses in the VAT report "
    pcn874RecordType: Pcn874RecordType
    " matching and prefill hints. Each list passed replaces the stored list of every business; omitted parts are kept "
    suggestions: SuggestionsInput
    " true for VAT-exempt dealers: missing VAT on their documents is not flagged "
    exemptDealer: Boolean
    " true when documents of these businesses may or may not carry VAT "
    optionalVAT: Boolean
    " true when a receipt without an invoice is enough documentation for charges of these businesses "
    isReceiptEnough: Boolean
    " true when charges of these businesses need no documents at all "
    isDocumentsOptional: Boolean
    " false marks the businesses as no longer in use "
    isActive: Boolean
  }

  " Matching and prefill hints of a business. On update, each list passed replaces the stored list and omitted fields are kept "
  input SuggestionsInput {
    " text fragments matched as case-sensitive substrings of a bank transaction's source description to suggest this business as the counterparty "
    phrases: [String!]
    " tags to suggest for charges of this business; only the id of each tag is used "
    tags: [TagInput!]
    " description to suggest for charges of this business "
    description: String
    " sender addresses, or wildcard patterns such as *@domain, that identify incoming emails of this business "
    emails: [String!]
    " how incoming emails of this business are turned into documents. On update it is merged field by field with the stored config "
    emailListener: SuggestionsEmailListenerConfigInput
    " when several businesses match the same transaction the higher priority wins; unset counts as 0 "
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

  " How incoming emails of a business are turned into documents "
  input SuggestionsEmailListenerConfigInput {
    " link patterns to look for in the email body; the documents behind matching links are fetched "
    internalEmailLinks: [String!]
    " true: the email body itself is rendered to a PDF document "
    emailBody: Boolean
    " attachment types to keep as documents; every type is kept when unset "
    attachments: [EmailAttachmentType!]
  }

  extend interface Charge {
    " the business whose books the charge belongs to (your business), never the other party of the deal "
    owner: Business!
  }

  extend type CommonCharge {
    " the business whose books the charge belongs to (your business), never the other party of the deal "
    owner: Business!
  }

  extend type FinancialCharge {
    " the business whose books the charge belongs to (your business), never the other party of the deal "
    owner: Business!
  }

  extend type ConversionCharge {
    " the business whose books the charge belongs to (your business), never the other party of the deal "
    owner: Business!
  }

  extend type SalaryCharge {
    " the business whose books the charge belongs to (your business), never the other party of the deal "
    owner: Business!
  }

  extend type InternalTransferCharge {
    " the business whose books the charge belongs to (your business), never the other party of the deal "
    owner: Business!
  }

  extend type DividendCharge {
    " the business whose books the charge belongs to (your business), never the other party of the deal "
    owner: Business!
  }

  extend type BusinessTripCharge {
    " the business whose books the charge belongs to (your business), never the other party of the deal "
    owner: Business!
  }

  extend type MonthlyVatCharge {
    " the business whose books the charge belongs to (your business), never the other party of the deal "
    owner: Business!
  }

  extend type BankDepositCharge {
    " the business whose books the charge belongs to (your business), never the other party of the deal "
    owner: Business!
  }

  extend type ForeignSecuritiesCharge {
    " the business whose books the charge belongs to (your business), never the other party of the deal "
    owner: Business!
  }

  extend type CreditcardBankCharge {
    " the business whose books the charge belongs to (your business), never the other party of the deal "
    owner: Business!
  }
`;
