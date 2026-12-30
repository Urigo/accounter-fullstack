import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The accumulated depreciation accounts of the request's business per depreciation category (asset group): which account the yearly depreciation charge credits, and a sale, write-off or cost refund debits, for the assets of a category, from a tax year on. Form 6111 and the financial statements report accumulated depreciation (פחת שנצבר) per asset group, so each group needs its own account with its own IRS code. An empty list means every category is booked to the one accumulated depreciation account of the admin context (adminContext.accumulatedDepreciationTaxCategory). Ordered by category, then first year "
    depreciationCategoryAccounts: [DepreciationCategoryAccount!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Sets the accumulated depreciation account of one depreciation category (asset group) for the request's business, from a tax year on, replacing what was saved for that category and year. From that year the yearly depreciation charge credits the category's depreciation to this account, and disposals and cost refunds of its assets debit it; earlier years stay as they are booked. It moves no balance: the accumulated depreciation of earlier years stays on the old account until a reclassification entry moves it, and a manual entry that already moves a category's share in that year must be removed or the share is counted twice. A disposal or cost refund debits the asset's whole accumulated depreciation, earlier years included, to the account in force in the disposal's year, so without that reclassification entry the disposal of an older asset leaves the category's account wrong; a null account has the mirror effect on the one account of the admin context. Stored ledger records change only when the depreciation charge is regenerated: a year that is open but already has a stored ledger keeps it until then, and the ledger lock readiness check reports the charge as stale. Refused for a depreciation expense account or the cost account of an asset, and when the ledger is locked on or after 1 January of that year "
    setDepreciationCategoryAccount(
      input: SetDepreciationCategoryAccountInput!
    ): DepreciationCategoryAccount!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Removes what setDepreciationCategoryAccount saved for one depreciation category and first tax year of the request's business, so that year and the following ones fall back to the category's earlier row or, without one, to the one accumulated depreciation account of the admin context. True when a row was removed, false when there was none. Refused when the ledger is locked on or after 1 January of that year "
    removeDepreciationCategoryAccount(
      " the depreciation category "
      categoryId: UUID!
      " the first tax year of the row to remove "
      effectiveFromYear: Int!
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " The accumulated depreciation account a business books one depreciation category (asset group) to, from a tax year on "
  type DepreciationCategoryAccount {
    " built from the business, the category and the first year "
    id: ID!
    " the depreciation category (asset group) "
    category: DepreciationCategory!
    " the first tax year the row applies to; it applies until a later row of the same category "
    effectiveFromYear: Int!
    " the tax category credited with the category's accumulated depreciation; null means the one accumulated depreciation account of the admin context, from that year on "
    accumulatedDepreciationTaxCategory: TaxCategory
  }

  " input for setDepreciationCategoryAccount "
  input SetDepreciationCategoryAccountInput {
    " the depreciation category (asset group), an ID from depreciationCategories "
    categoryId: UUID!
    " the first tax year the account applies to, 2000 to 2100; the whole year must be after the ledger lock date "
    effectiveFromYear: Int!
    " the tax category to credit with the category's accumulated depreciation, one of the request's business; null goes back to the one accumulated depreciation account of the admin context from that year on "
    accumulatedDepreciationTaxCategoryId: UUID
  }
`;
