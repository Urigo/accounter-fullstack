// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `BusinessTransactionsSection`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  BusinessTransactionsSectionQuery,
  BusinessTransactionsSectionQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const businessTransactionsSectionQuery: MirroredQuery<
  BusinessTransactionsSectionQuery,
  BusinessTransactionsSectionQueryVariables
> = graphql`
  query BusinessTransactionsSectionQuery($businessId: UUID!) {
    transactionsByFinancialEntity(financialEntityID: $businessId) {
      id
      ... on Transaction {
        id
        isFee
        swiftStatus {
          state
          description
        }
        chargeId
        eventDate
        effectiveDate
        sourceEffectiveDate
        amount {
          raw
          formatted
        }
        cryptoExchangeRate {
          rate
        }
        account {
          id
          name
          type
        }
        sourceDescription
        referenceKey
        counterparty {
          __typename
          name
          id
        }
        missingInfoSuggestions {
          business {
            id
          }
        }
      }
      ... on Transaction {
        id
        account {
          id
          name
          type
        }
        amount {
          currency
          raw
        }
        counterparty {
          id
          name
        }
        effectiveDate
        eventDate
        referenceKey
        sourceDescription
      }
    }
  }
`;
