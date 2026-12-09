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
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Rename a sort code of the caller's business or change its default IRS code. Omitted or null fields keep their value. Returns true, also when the business has no sort code with this key. "
    updateSortCode(
      " the numeric code of the sort code to change; the key itself cannot be changed "
      key: Int!
      fields: UpdateSortCodeFieldsInput!
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
  }

  " input variables for updateSortCode. Omitted or null fields keep their stored value "
  input UpdateSortCodeFieldsInput {
    name: String
    " IRS code given to businesses and tax categories created under this sort code without an IRS code of their own "
    defaultIrsCode: Int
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
