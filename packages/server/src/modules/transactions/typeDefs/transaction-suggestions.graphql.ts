import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Transactions of the same owner with exactly the same source description or the same counter account as the given one, in no particular order and not paginated. The given transaction is among them. Use it to give a whole group the same counterparty with updateTransactions "
    similarTransactions(
      " The transaction to compare with. An unknown id is an error "
      transactionId: UUID!
      " true: only transactions that have no counterparty. Default false "
      withMissingInfo: Boolean
    ): [Transaction!]! @requiresAuth
  }

  extend interface Transaction {
    " suggested counterparty for a transaction that has none, from the businesses' own phrases and rules, the other side of a transfer between two of the owner's accounts, the customer of an invoice the payment names, and built-in rules on its source, description and amount. Null when it already has a counterparty or nothing can be suggested "
    missingInfoSuggestions: TransactionSuggestions
  }

  extend type CommonTransaction {
    missingInfoSuggestions: TransactionSuggestions
  }

  extend type ConversionTransaction {
    missingInfoSuggestions: TransactionSuggestions
  }

  " A suggested counterparty for a transaction that has none. Nothing is applied: set it with updateTransaction or updateTransactions "
  type TransactionSuggestions {
    " the suggested counterparty; pass its id as fields.counterpartyId "
    business: FinancialEntity!
  }
`;
