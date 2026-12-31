import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " How much each business is used: the number of bank transactions, documents, misc expenses and ledger records that reference it. One row per id, in the order of ids; a business referenced nowhere gets zeros. Use it before deleteBusiness or mergeBusinesses to see what a business is attached to. "
    businessesUsage(" ids of the businesses to count for " ids: [UUID!]!): [BusinessUsage!]!
      @requiresAuth
  }

  " usage summary of a business across the system, used to spot unused businesses "
  type BusinessUsage {
    " same value as businessId; present so the type has a unique identifier "
    id: UUID!
    businessId: UUID!
    " number of bank transactions whose counterparty is this business "
    totalTransactions: Int!
    " number of documents with this business as debtor or creditor "
    totalDocuments: Int!
    " number of misc expenses with this business as debtor or creditor "
    totalMiscExpenses: Int!
    " number of ledger record sides (debit or credit accounts) this business sits on "
    totalLedgerRecords: Int!
  }
`;
