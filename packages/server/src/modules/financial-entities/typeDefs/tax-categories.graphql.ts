import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " All tax categories (bookkeeping accounts: revenue, expense, VAT, reserves) of the businesses in scope. Not paginated and in no particular order; entries without a name are left out. "
    taxCategories(
      " only the tax categories used in this calendar year: a debit or credit entity of a ledger record whose invoice date falls in the year, as the yearly reports count it. Omit for all "
      usedInYear: Int
    ): [TaxCategory!]! @requiresAuth
    " One tax category by id. Errors with code NOT_FOUND when it does not exist or is not visible to the caller. "
    taxCategory(id: UUID!): TaxCategory! @requiresAuth
    " The default tax category of a business: the account its charges post to unless a charge sets its own. Null when the business has none. "
    taxCategoryByBusinessId(businessId: UUID!): TaxCategory @requiresAuth
  }

  extend interface Charge {
    " the tax category (bookkeeping account) of the charge: its own when set, otherwise the default tax category of its counterparty. Null when neither exists "
    taxCategory: TaxCategory
  }

  extend type CommonCharge {
    " the tax category (bookkeeping account) of the charge: its own when set, otherwise the default tax category of its counterparty. Null when neither exists "
    taxCategory: TaxCategory
  }

  extend type FinancialCharge {
    " the tax category (bookkeeping account) of the charge: its own when set, otherwise the default tax category of its counterparty. Null when neither exists "
    taxCategory: TaxCategory
  }

  extend type ConversionCharge {
    " the tax category (bookkeeping account) of the charge: its own when set, otherwise the default tax category of its counterparty. Null when neither exists "
    taxCategory: TaxCategory
  }

  extend type SalaryCharge {
    " the tax category (bookkeeping account) of the charge: its own when set, otherwise the default tax category of its counterparty. Null when neither exists "
    taxCategory: TaxCategory
  }

  extend type InternalTransferCharge {
    " the tax category (bookkeeping account) of the charge: its own when set, otherwise the default tax category of its counterparty. Null when neither exists "
    taxCategory: TaxCategory
  }

  extend type DividendCharge {
    " the tax category (bookkeeping account) of the charge: its own when set, otherwise the default tax category of its counterparty. Null when neither exists "
    taxCategory: TaxCategory
  }

  extend type BusinessTripCharge {
    " the tax category (bookkeeping account) of the charge: its own when set, otherwise the default tax category of its counterparty. Null when neither exists "
    taxCategory: TaxCategory
  }

  extend type MonthlyVatCharge {
    " the tax category (bookkeeping account) of the charge: its own when set, otherwise the default tax category of its counterparty. Null when neither exists "
    taxCategory: TaxCategory
  }

  extend type LtdFinancialEntity {
    " the default tax category of the business: the account its charges post to unless a charge sets its own. Null when none is linked "
    taxCategory: TaxCategory
  }

  extend type BankDepositCharge {
    " the tax category (bookkeeping account) of the charge: its own when set, otherwise the default tax category of its counterparty. Null when neither exists "
    taxCategory: TaxCategory
  }

  extend type ForeignSecuritiesCharge {
    " the tax category (bookkeeping account) of the charge: its own when set, otherwise the default tax category of its counterparty. Null when neither exists "
    taxCategory: TaxCategory
  }

  extend type CreditcardBankCharge {
    " the tax category (bookkeeping account) of the charge: its own when set, otherwise the default tax category of its counterparty. Null when neither exists "
    taxCategory: TaxCategory
  }

  " A bookkeeping account (revenue, expense, VAT, reserves) used on the debit and credit sides of ledger records; never a real-world party "
  type TaxCategory implements FinancialEntity & Node {
    " a UUID; also the id of the Node interface: the object can be fetched again with node(id:) "
    id: ID!
    " the owning business whose books this tax category belongs to "
    ownerId: UUID
    name: String!
    " tax-authority reporting code the tax category rolls up into for statutory annual filings, when it overrides its sort code's default (sortCode.defaultIrsCode). Null when it has none of its own: the reports then use its sort code's default IRS code, which is the common case "
    irsCode: Int
    createdAt: DateTime!
    updatedAt: DateTime!
    " false for a tax category marked as no longer in use; true when the flag was never set "
    isActive: Boolean!
    " whether ledger records of this category are excluded from tax calculations "
    taxExcluded: Boolean!
    " whether the year-end exchange revaluation charge (generateRevaluationCharge) revalues this category's foreign-currency balance to the exchange rate of the revaluation date, as it does the accounts' tax categories. For balances held with a supplier in foreign currency, such as credits and deposits "
    revalueAtYearEnd: Boolean!
    " businesses this tax category is the default for "
    businesses: [Business!]!
  }

  extend type Mutation {
    " Update a tax category (bookkeeping account): name, sort code, IRS code, active flag, tax exclusion. Fields that are omitted or null keep their value, apart from irsCode: null clears it, so the category follows its sort code's default IRS code. Returns the tax category after the update, or CommonError; the two underlying writes are one transaction. A change the ledger lock refuses (see fields.sortCode, fields.irsCode and fields.taxExcluded) is an error, not a CommonError. "
    updateTaxCategory(
      taxCategoryId: UUID!
      fields: UpdateTaxCategoryInput!
    ): UpdateTaxCategoryResponse!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Create a tax category (bookkeeping account) owned by the caller's business. Fails with an error, not a CommonError. To make it the default of a business, pass its id as taxCategory to updateBusiness. "
    insertTaxCategory(fields: InsertTaxCategoryInput!): TaxCategory!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " result of updateTaxCategory: the updated tax category, or CommonError with the reason it failed "
  union UpdateTaxCategoryResponse = TaxCategory | CommonError

  " input for updateTaxCategory. An omitted or null field keeps its stored value, apart from irsCode "
  input UpdateTaxCategoryInput {
    name: String
    " key of the sort code (chart-of-accounts group) the tax category is reported under. Moving the category to another sort code is refused (error code LEDGER_LOCK_CLASSIFICATION_ERROR) when the category has ledger records dated on or before the ledger lock date, because the reports of those closed years would change; the error says how far a person has to reopen the ledger first "
    sortCode: Int
    " tax year the sort code, IRS code or taxExcluded change in this call starts from: the tax category keeps its earlier classification in the reports of the years before it. Use it for a tax category that really changed (under sort code 100 through 2024, under 200 from 2025 on): with 2025 here the 2024 reports stay as they were, and the ledger lock refuses the change only when a locked ledger record of the tax category has its invoice date in 2025 or later. Omit it for a correction that should apply to every year, which is refused when any locked record uses the tax category. Its balance at the end of the year before moves to the new line with it; no ledger entry is made "
    classificationFromYear: Int
    " tax-authority reporting code for statutory annual filings, overriding the sort code's default IRS code. Set it only where the category differs from its sort code's default: a new code equal to that default is not stored, and the category follows its sort code instead (irsCode reads null), unless the default was another code in some tax year the change covers: then the code is stored, so that year reports it too. Null clears it, so the category follows its sort code's default; omitted keeps it. A change that moves the category to another line of the statutory reports (the code it has or inherits becomes another one) is refused (error code LEDGER_LOCK_CLASSIFICATION_ERROR) when the category has ledger records dated on or before the ledger lock date, because form 6111 of those closed years would change; the error says how far a person has to reopen the ledger first "
    irsCode: Int
    " false marks the tax category as no longer in use "
    isActive: Boolean

    " name of this account in the Hashavshevet accounting software. Stored only: no field returns it. An empty string is ignored "
    hashavshevetName: String
    " true excludes the ledger records of this category from tax calculations. The tax report reads it only for a category under a sort code that has a tax treatment. Changing it there is refused (error code LEDGER_LOCK_CLASSIFICATION_ERROR) when the category has ledger records dated on or before the ledger lock date, because the tax computation of those closed years would change; the error says how far a person has to reopen the ledger first "
    taxExcluded: Boolean
    " true has the year-end exchange revaluation charge revalue this category's foreign-currency balance; takes effect when that charge's ledger is generated again "
    revalueAtYearEnd: Boolean
  }

  " input for insertTaxCategory "
  input InsertTaxCategoryInput {
    name: String!
    " key of the sort code (chart-of-accounts group) the tax category is reported under "
    sortCode: Int
    " tax-authority reporting code for statutory annual filings, overriding the sort code's default IRS code. Omit it (the common case) and the category follows the default IRS code of its sortCode. A code equal to that default is not stored: the category follows its sort code and irsCode reads null, unless the default was another code in some earlier tax year: then the code is stored "
    irsCode: Int
    " name of this account in the Hashavshevet accounting software. Stored only: no field returns it "
    hashavshevetName: String
    " true excludes the ledger records of this category from tax calculations. Default false "
    taxExcluded: Boolean
    " true has the year-end exchange revaluation charge revalue this category's foreign-currency balance. Default false "
    revalueAtYearEnd: Boolean
    " default true "
    isActive: Boolean
  }
`;
