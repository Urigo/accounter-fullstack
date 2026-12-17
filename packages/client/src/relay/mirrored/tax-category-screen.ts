// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `TaxCategoryScreen`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type { TaxCategoryScreenQuery, TaxCategoryScreenQueryVariables } from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const taxCategoryScreenQuery: MirroredQuery<
  TaxCategoryScreenQuery,
  TaxCategoryScreenQueryVariables
> = graphql`
  query TaxCategoryScreenQuery($taxCategoryId: UUID!) {
    financialEntity(id: $taxCategoryId) {
      __typename
      id
      name
      ... on TaxCategory {
        ... on TaxCategory {
          id
          ... on TaxCategory {
            id
            name
            createdAt
            isActive
            taxExcluded
            revalueAtYearEnd
            irsCode
            sortCode {
              id
              key
              name
              defaultIrsCode
            }
          }
          ... on TaxCategory {
            id
            ownerId
            name
            sortCode {
              id
              key
              name
            }
            irsCode
            taxExcluded
            revalueAtYearEnd
            isActive
          }
          businesses {
            id
            name
          }
        }
      }
    }
  }
`;
