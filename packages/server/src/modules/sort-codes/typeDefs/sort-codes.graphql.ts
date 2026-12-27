import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Every sort code (the numeric chart-of-accounts groups that financial reports bucket by) of the businesses in scope. Not paginated and in no particular order. "
    allSortCodes: [SortCode!]! @requiresAuth
    " The sort codes of one owning business. Empty when it has none. "
    allSortCodesByBusiness(
      " id of the owning business (a UUID, typed as String) "
      ownerId: String!
    ): [SortCode!]! @requiresAuth
    " One sort code by its key and owning business. Null when that business has no sort code with this key. "
    sortCode(
      " the numeric code "
      key: Int!
      " id of the owning business (a UUID, typed as String) "
      ownerId: String!
    ): SortCode @requiresAuth
  }

  extend type Mutation {
    " Add a sort code (chart-of-accounts group) to the caller's business. Fails when the key is already used by that business. Returns true; read the new sort code back with sortCode. "
    addSortCode(
      name: String!
      " the numeric code; unique per owning business "
      key: Int!
      " IRS code given to businesses and tax categories created under this sort code without an IRS code of their own "
      defaultIrsCode: Int
      " what the sort code means for the tax computation. Omitted: the treatment of the key in the standard Israeli chart of accounts (931 RESERVES, 990 NONTAXABLE_LINKAGE, 991 REGULAR_RATE_INCOME, 945 BUSINESS_TRIPS, 922 NON_DEDUCTIBLE_RND), none for any other key. Null: none "
      taxTreatment: SortCodeTaxTreatment
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Rename a sort code of the caller's business, change its default IRS code or its tax treatment. Omitted fields keep their value; a null name or default IRS code also keeps it, a null tax treatment clears it. Returns true, also when the business has no sort code with this key. A change of the tax treatment or the default IRS code is refused (code LEDGER_LOCK_CLASSIFICATION_ERROR) when ledger records on or before the ledger lock date use the sort code, because it would change the reports of a locked period: reopen the ledger with unlockLedger, make the change, lock again. A change that goes through is written to the audit log. Closed to AI agents. "
    updateSortCode(
      " the numeric code of the sort code to change; the key itself cannot be changed "
      key: Int!
      fields: UpdateSortCodeFieldsInput!
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " input variables for updateSortCode. Omitted fields keep their stored value "
  input UpdateSortCodeFieldsInput {
    " null keeps the stored name "
    name: String
    " IRS code given to businesses and tax categories created under this sort code without an IRS code of their own; null keeps the stored value "
    defaultIrsCode: Int
    " what the sort code means for the tax computation; null clears it (no special treatment). It changes the tax report, the tax-expense charge and 6111 of every year the sort code has ledger records in, so a change is refused when one of them is locked "
    taxTreatment: SortCodeTaxTreatment
    " tax year the tax treatment or default IRS code change in this call starts from: the reports of the years before it keep the earlier value, and the ledger lock refuses the change only when a locked ledger record under this sort code has its invoice date in that year or later. Omit it for a correction that should apply to every year "
    classificationFromYear: Int
  }

  " What a sort code means for the tax computation (the tax report, the tax-expense charge and SHAAM 6111). Several sort codes can share a treatment; a treatment no sort code has is not applied "
  enum SortCodeTaxTreatment {
    " reserves (vacation, recuperation; 931 in the standard chart): added back to taxable income (6111 line 150) and, from tax year 2025, kept out of R&D for tax and its section 20A three-year spread. Tax-excluded tax categories under it get neither "
    RESERVES
    " financing (990 in the standard chart): its tax-excluded tax categories are added back as non-taxable linkage differences "
    NONTAXABLE_LINKAGE
    " income taxed at the regular rate, never at a preferred rate, e.g. capital gains on fixed assets (991 in the standard chart) "
    REGULAR_RATE_INCOME
    " business trips (945 in the standard chart): its tax-excluded tax categories are added back with the business trips' excess expenses "
    BUSINESS_TRIPS
    " R&D (922 in the standard chart) whose tax-excluded tax categories are added back with R&D for tax, as non-deductible "
    NON_DEDUCTIBLE_RND
    " depreciation of R&D assets, booked inside R&D expenses: deducted in its year as depreciation (6111 lines 120 and 130), so it is kept out of R&D for tax, which means out of the R&D add-back and out of the section 20A three-year spread. No sort code has it by default. Set it with classificationFromYear from the tax year the filing changes: the years before keep their depreciation inside R&D for tax, their thirds in the following years included "
    RND_DEPRECIATION
  }

  " The numeric chart-of-accounts grouping (kod miyun) that financial reports bucket by. Attached to businesses and tax categories "
  type SortCode {
    " the owning business id and the key, joined by a vertical bar "
    id: ID!
    " the numeric code; unique per owning business "
    key: Int!
    " the business whose chart of accounts this sort code belongs to "
    ownerId: UUID!
    name: String
    " IRS code given to businesses and tax categories created under this sort code without an IRS code of their own "
    defaultIrsCode: Int
    " what the sort code means for the tax computation; null when it has no special treatment "
    taxTreatment: SortCodeTaxTreatment
  }

  extend type LtdFinancialEntity {
    " the sort code (chart-of-accounts group) the business is reported under; null when none is set "
    sortCode: SortCode
  }

  extend type PersonalFinancialEntity {
    " the sort code (chart-of-accounts group) the business is reported under; null when none is set "
    sortCode: SortCode
  }

  extend interface FinancialEntity {
    " the sort code (chart-of-accounts group) the entity is reported under; null when none is set "
    sortCode: SortCode
  }

  extend interface Business {
    " the sort code (chart-of-accounts group) the business is reported under; null when none is set "
    sortCode: SortCode
  }

  extend type TaxCategory {
    " the sort code (chart-of-accounts group) the tax category is reported under; null when none is set "
    sortCode: SortCode
  }
`;
