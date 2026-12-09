import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Bank and card transactions with no counterparty, grouped by normalised source description, largest group first. The starting point for bulk categorisation: pick a group, then set the counterparty of its transactions with updateTransactions. Paged over the groups by limit and offset; totalGroups and totalTransactions cover all pages. "
    uncategorizedTransactionGroups(
      " Omitted: every transaction with no counterparty in the read scope "
      filters: UncategorizedTransactionGroupsFilters
      " how many transaction and charge ids to return per group (1-500) "
      sampleSize: Int = 5
      " groups per page (1-1000) "
      limit: Int = 200
      " groups to skip, for paging "
      offset: Int = 0
    ): UncategorizedTransactionGroupsResult! @requiresAuth
  }

  " filters for uncategorizedTransactionGroups "
  input UncategorizedTransactionGroupsFilters {
    " Include only transactions owned by these financial entities (must be within the authorized read scope) "
    byOwners: [UUID!]
    " Include only transactions with event date on or after this date "
    fromEventDate: TimelessDate
    " Include only transactions with event date on or before this date "
    toEventDate: TimelessDate
    " Return only these groups (their keys, as returned in UncategorizedTransactionGroup.key). An empty list returns nothing "
    keys: [String!]
    " Return only groups with at least this many transactions "
    minCount: Int
  }

  " a page of uncategorised transaction groups "
  type UncategorizedTransactionGroupsResult {
    " groups matching the filters, across all pages "
    totalGroups: Int!
    " transactions in those groups, across all pages "
    totalTransactions: Int!
    " the groups of this page, most transactions first "
    groups: [UncategorizedTransactionGroup!]!
  }

  " transactions with no counterparty that share a normalised source description "
  type UncategorizedTransactionGroup {
    " the normalised description: lower case, whitespace collapsed, runs of 4+ digits replaced by # "
    key: String!
    " the source description of the group's most recent transaction "
    sampleDescription: String
    " transactions in the group "
    transactionCount: Int!
    " distinct charges the group's transactions belong to "
    chargeCount: Int!
    " sum of the group's amounts per currency (signed: negative is money out) "
    totals: [UncategorizedTransactionGroupTotal!]!
    " earliest event date in the group "
    minEventDate: TimelessDate!
    " latest event date in the group "
    maxEventDate: TimelessDate!
    " up to sampleSize transaction ids, most recent first "
    transactionIds: [UUID!]!
    " up to sampleSize distinct charge ids of the group's transactions, not necessarily the charges of transactionIds "
    chargeIds: [UUID!]!
  }

  " one currency's sum within an uncategorised transaction group "
  type UncategorizedTransactionGroupTotal {
    currency: Currency!
    " signed sum of the group's amounts in this currency: negative is money out "
    amount: Float!
    " transactions of the group in this currency "
    transactionCount: Int!
  }
`;
