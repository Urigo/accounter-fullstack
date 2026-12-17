// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `BusinessLedgerInfo`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  BusinessLedgerInfoQuery,
  BusinessLedgerInfoQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const businessLedgerInfoQuery: MirroredQuery<
  BusinessLedgerInfoQuery,
  BusinessLedgerInfoQueryVariables
> = graphql`
  query BusinessLedgerInfoQuery($filters: BusinessTransactionsFilter) {
    businessTransactionsFromLedgerRecords(filters: $filters) {
      ... on BusinessTransactionsFromLedgerRecordsSuccessfulResult {
        __typename
        businessTransactions {
          amount {
            formatted
            raw
          }
          business {
            __typename
            id
            name
          }
          foreignAmount {
            formatted
            raw
            currency
          }
          invoiceDate
          reference
          details
          counterAccount {
            __typename
            id
            name
          }
          chargeId
        }
      }
      ... on CommonError {
        __typename
        message
      }
    }
  }
`;
