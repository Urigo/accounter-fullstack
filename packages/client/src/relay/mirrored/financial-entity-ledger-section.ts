// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `FinancialEntityLedgerSection`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  FinancialEntityLedgerSectionQuery,
  FinancialEntityLedgerSectionQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const financialEntityLedgerSectionQuery: MirroredQuery<
  FinancialEntityLedgerSectionQuery,
  FinancialEntityLedgerSectionQueryVariables
> = graphql`
  query FinancialEntityLedgerSectionQuery(
    $financialEntityIds: [UUID!]
    $ownerIds: [UUID!]
    $fromAnyDate: TimelessDate
    $toAnyDate: TimelessDate
    $limit: Int
  ) {
    ledgerRecordsByFilters(
      filters: {
        financialEntityIds: $financialEntityIds
        ownerIds: $ownerIds
        fromAnyDate: $fromAnyDate
        toAnyDate: $toAnyDate
        limit: $limit
        newestFirst: true
      }
    ) {
      id
      ... on LedgerRecord {
        id
        creditAccount1 {
          __typename
          id
          name
        }
        creditAccount2 {
          __typename
          id
          name
        }
        debitAccount1 {
          __typename
          id
          name
        }
        debitAccount2 {
          __typename
          id
          name
        }
        creditAmount1 {
          formatted
          currency
        }
        creditAmount2 {
          formatted
          currency
        }
        debitAmount1 {
          formatted
          currency
        }
        debitAmount2 {
          formatted
          currency
        }
        localCurrencyCreditAmount1 {
          formatted
          raw
        }
        localCurrencyCreditAmount2 {
          formatted
          raw
        }
        localCurrencyDebitAmount1 {
          formatted
          raw
        }
        localCurrencyDebitAmount2 {
          formatted
          raw
        }
        invoiceDate
        valueDate
        description
        reference
      }
    }
  }
`;
