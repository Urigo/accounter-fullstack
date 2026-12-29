import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Every depreciation category, each with its annual rate, in no fixed order: the statutory list of the Israeli Income Tax (Depreciation) Regulations 1941 (about 150 asset kinds, isSystem true, each with its legal reference) and the few categories that were there before it (isSystem false). The list is shared by all businesses, not owned by one, and cannot be changed through the API; inUse tells which ones this business has assets in. Use a category's ID as categoryId when recording an asset "
    depreciationCategories: [DepreciationCategory!]!
    " The depreciation records (fixed assets) bought with one charge; an empty list when the charge has none. For all the assets of the business use depreciationRecords, and for the yearly figures depreciationReport "
    depreciationRecordsByCharge(
      " the charge that bought the assets "
      chargeId: UUID!
    ): [DepreciationRecord!]! @requiresAuth
  }

  extend type CommonCharge {
    " depreciation records "
    depreciationRecords: [DepreciationRecord!]!
  }

  extend type ChargeMetadata {
    " how many depreciation records (fixed assets) the charge bought "
    depreciationRecordsCount: Int!
  }

  " represent a depreciation record for a charge"
  type DepreciationRecord {
    id: UUID!
    " the charge that bought the asset "
    chargeId: UUID!
    " the charge that bought the asset "
    charge: Charge!
    " the asset's cost, in the currency it was paid in. When the record stores no amount it is the charge's total as a positive cost, in the local currency "
    amount: FinancialAmount!
    " the asset's cost basis in the local currency: the override when set, else the amount converted at the activation date's rate. Null when the record has no amount "
    localAmount: FinancialAmount
    " the local cost basis override, if set "
    localAmountOverride: Float
    " the asset's own cost account, if set; otherwise the asset account is the tax category of the charge that bought it "
    assetTaxCategory: TaxCategory
    " the rate the amount was converted at; null for local-currency records and overrides "
    exchangeRate: Float
    " the date of the rate the amount was converted at; null for local-currency records and overrides "
    exchangeRateDate: TimelessDate
    " the day the asset was put into use (YYYY-MM-DD); depreciation is computed from it "
    activationDate: TimelessDate!
    " the depreciation category, which sets the annual rate "
    category: DepreciationCategory!
    " the expense group the asset's depreciation is booked to; null when not set "
    type: DepreciationType
  }

  " represent a category of depreciation "
  type DepreciationCategory {
    id: UUID!
    " the category's name, such as the asset class "
    name: String!
    " annual rate in percent, with up to four decimals (6.6667 for a rate of 6 and two thirds); 0 for a category that is not depreciated "
    percentage: Float!
    " the category's name in Hebrew, as the regulations word it; null for a category a user added "
    nameHe: String
    " true when the category comes from the depreciation regulations (the statutory rate list); false for one a user added "
    isSystem: Boolean!
    " the regulation and item that set this rate, in Hebrew; null for a category a user added "
    legalReference: String
    " conditions of the rate, such as which assets or dates it applies to; null when there are none "
    notes: String
    " the fixed asset group the category normally belongs to on Form 6111 and in the financial statements; a suggestion, null when not set "
    assetClass: DepreciationAssetClass
    " the Form 6111 line of the cost of this group of assets (8010 to 8090 for fixed assets, 8610 to 8690 for intangibles), derived from assetClass; null when the category has no asset class "
    form6111CostCode: Int
    " the Form 6111 line of the accumulated depreciation of this group (8110 to 8190), derived from assetClass; null when the category has no asset class, and for intangibles, which Form 6111 reports net "
    form6111AccumulatedDepreciationCode: Int
    " true when the business of the request has at least one asset recorded in this category "
    inUse: Boolean! @requiresAuth
  }

  " the group of fixed or intangible assets a depreciation category belongs to, as Form 6111 groups them "
  enum DepreciationAssetClass {
    " land and buildings (6111 lines 8010 and 8110) "
    BUILDINGS
    " leasehold improvements (8020 and 8120) "
    LEASEHOLD_IMPROVEMENTS
    " machinery and equipment (8030 and 8130) "
    MACHINERY_AND_EQUIPMENT
    " vehicles (8040 and 8140) "
    VEHICLES
    " computers and data processing equipment (8050 and 8150) "
    COMPUTERS
    " furniture and fittings (8060 and 8160) "
    FURNITURE
    " other fixed assets (8090 and 8190) "
    OTHER_FIXED
    " goodwill (8610) "
    GOODWILL
    " patents and copyrights (8630) "
    PATENTS_AND_COPYRIGHTS
    " other intangible assets (8690) "
    OTHER_INTANGIBLE
  }

  extend type Mutation {
    " Changes fields of a depreciation record (a fixed asset). A field left out, or passed as null, keeps its stored value, except localAmount and assetTaxCategoryId, where null clears. Returns a CommonError with a generic message when no record has that ID or the write fails. The depreciation of every year is computed from the record on each read, so past years' figures change too. It does not send the charge back for accountant review "
    updateDepreciationRecord(
      input: UpdateDepreciationRecordInput!
    ): UpdateDepreciationRecordResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Records a fixed asset bought with a charge as a depreciation record of the request's business, so its cost is spread over the years by its category's rate instead of being expensed at once. One charge may hold several records. Returns a CommonError with a generic message when the write fails "
    insertDepreciationRecord(
      input: InsertDepreciationRecordInput!
    ): InsertDepreciationRecordResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Deletes a depreciation record together with its disposals and cost refunds: the asset leaves the depreciation report of every year. Returns true even when no record has that ID "
    deleteDepreciationRecord(
      " the depreciation record's ID "
      depreciationRecordId: UUID!
    ): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Blocked: always returns a CommonError and changes nothing. Depreciation categories are one list of statutory rates shared by all businesses, and it changes only through a migration "
    updateDepreciationCategory(
      input: UpdateDepreciationCategoryInput!
    ): UpdateDepreciationCategoryResult!
      @deprecated(
        reason: "Blocked: depreciation categories are a fixed list shared by all businesses, changed only through a migration. Read them with depreciationCategories"
      )
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Blocked: always returns a CommonError and adds nothing. Depreciation categories are one list of statutory rates shared by all businesses, and it changes only through a migration "
    insertDepreciationCategory(
      input: InsertDepreciationCategoryInput!
    ): InsertDepreciationCategoryResult!
      @deprecated(
        reason: "Blocked: depreciation categories are a fixed list shared by all businesses, changed only through a migration. Read them with depreciationCategories"
      )
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Blocked: always fails and deletes nothing. Depreciation categories are one list of statutory rates shared by all businesses, and it changes only through a migration "
    deleteDepreciationCategory(" the category's ID " depreciationCategoryId: UUID!): Boolean!
      @deprecated(
        reason: "Blocked: depreciation categories are a fixed list shared by all businesses, changed only through a migration. Read them with depreciationCategories"
      )
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " depreciation type: the expense group an asset's yearly depreciation is booked to when the year's depreciation expenses ledger is generated "
  enum DepreciationType {
    " general and management expenses "
    GENERAL_AND_MANAGEMENT
    " marketing expenses "
    MARKETING
    " research and development expenses "
    RESEARCH_AND_DEVELOPMENT
  }

  " input variables for insertDepreciationRecord "
  input InsertDepreciationRecordInput {
    " the charge that bought the asset "
    chargeId: UUID!
    " the asset's cost as a positive amount, in the given currency. When left out, the charge's total is shown as the cost, but the asset has no cost basis to depreciate or dispose of until an amount is set "
    amount: Float
    " the currency of amount "
    currency: Currency
    " cost basis override in the local currency, for an asset paid for in a foreign currency "
    localAmount: Float
    " the asset's cost account; defaults to the tax category of the charge that bought it. Set it when one charge buys several assets "
    assetTaxCategoryId: UUID
    " the day the asset was put into use (YYYY-MM-DD); depreciation is computed from it "
    activationDate: TimelessDate!
    " the expense group the depreciation is booked to. Nullable, but generating the year's depreciation expenses ledger fails on a depreciating asset without one "
    type: DepreciationType
    " the depreciation category, from depreciationCategories; it sets the annual rate "
    categoryId: UUID!
  }

  " result type for insertDepreciationRecord "
  union InsertDepreciationRecordResult = DepreciationRecord | CommonError

  " input variables for updateDepreciationRecord "
  input UpdateDepreciationRecordInput {
    " the depreciation record to change "
    id: UUID!
    " moves the asset to another charge; left out or null keeps the charge "
    chargeId: UUID
    " the asset's cost as a positive amount; left out or null keeps it "
    amount: Float
    " the currency of amount; left out or null keeps it "
    currency: Currency
    " cost basis override in the local currency; null clears it, leaving it out keeps it "
    localAmount: Float
    " the asset's cost account; null clears it (back to the charge's tax category), leaving it out keeps it "
    assetTaxCategoryId: UUID
    " the day the asset was put into use (YYYY-MM-DD); left out or null keeps it "
    activationDate: TimelessDate
    " the expense group the depreciation is booked to; left out or null keeps it "
    type: DepreciationType
    " the depreciation category; left out or null keeps it "
    categoryId: UUID
  }

  " result type for updateDepreciationRecord "
  union UpdateDepreciationRecordResult = DepreciationRecord | CommonError

  " input variables for insertDepreciationCategory "
  input InsertDepreciationCategoryInput {
    " the category's name "
    name: String!
    " annual rate in percent, 0 to 100; 0 for a category that is not depreciated "
    percentage: Float!
  }

  " result type for insertDepreciationCategory "
  union InsertDepreciationCategoryResult = DepreciationCategory | CommonError

  " input variables for updateDepreciationCategory "
  input UpdateDepreciationCategoryInput {
    " the category to change "
    id: UUID!
    " the new name; left out or null keeps it "
    name: String
    " annual rate in percent, 0 to 100; 0 for a category that is not depreciated "
    percentage: Float
  }

  " result type for updateDepreciationCategory "
  union UpdateDepreciationCategoryResult = DepreciationCategory | CommonError
`;
