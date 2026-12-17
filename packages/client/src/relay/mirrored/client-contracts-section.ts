// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `ClientContractsSection`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  ClientContractsSectionQuery,
  ClientContractsSectionQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const clientContractsSectionQuery: MirroredQuery<
  ClientContractsSectionQuery,
  ClientContractsSectionQueryVariables
> = graphql`
  query ClientContractsSectionQuery($clientId: UUID!) {
    contractsByClient(clientId: $clientId) {
      id
      purchaseOrders
      startDate
      endDate
      amount {
        raw
        currency
      }
      billingCycle
      isActive
      product
      documentType
      remarks
      plan
      msCloud
      operationsLimit
    }
  }
`;
