// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `IsraeliCorporationLookup`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  IsraeliCorporationLookupQuery,
  IsraeliCorporationLookupQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const israeliCorporationLookupQuery: MirroredQuery<
  IsraeliCorporationLookupQuery,
  IsraeliCorporationLookupQueryVariables
> = graphql`
  query IsraeliCorporationLookupQuery($corporationNumber: String!) {
    israeliCorporation(corporationNumber: $corporationNumber) {
      id
      name
      englishName
      status
      subStatus
      corporationType
      contactType
      limitType
      purpose
      registrationDate
      lastAnnualReport
      isGovernmental
      violations
      address {
        street
        houseNumber
        city
        zipCode
        country
      }
    }
  }
`;
