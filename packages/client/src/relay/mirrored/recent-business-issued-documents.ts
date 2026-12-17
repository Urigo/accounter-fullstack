// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `RecentBusinessIssuedDocuments`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  RecentBusinessIssuedDocumentsQuery,
  RecentBusinessIssuedDocumentsQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const recentBusinessIssuedDocumentsQuery: MirroredQuery<
  RecentBusinessIssuedDocumentsQuery,
  RecentBusinessIssuedDocumentsQueryVariables
> = graphql`
  query RecentBusinessIssuedDocumentsQuery($businessId: UUID!, $limit: Int) {
    recentDocumentsByBusiness(businessId: $businessId, limit: $limit) {
      id
      ... on FinancialDocument {
        issuedDocumentInfo {
          id
          status
          externalId
        }
      }
      ... on Document {
        id
        documentType
        image
        file
        description
        remarks
        charge {
          id
        }
        ... on FinancialDocument {
          amount {
            raw
            formatted
            currency
          }
          missingInfoSuggestions {
            amount {
              raw
              formatted
              currency
            }
            isIncome
            counterparty {
              __typename
              id
              name
            }
            owner {
              __typename
              id
              name
            }
          }
          date
          vat {
            raw
            formatted
            currency
          }
          serialNumber
          allocationNumber
          creditor {
            __typename
            id
            name
            ... on LtdFinancialEntity {
              country {
                id
                code
              }
            }
          }
          debtor {
            __typename
            id
            name
            ... on LtdFinancialEntity {
              country {
                id
                code
              }
            }
          }
          issuedDocumentInfo {
            id
            status
            originalDocument {
              income {
                description
              }
            }
          }
        }
      }
    }
  }
`;
