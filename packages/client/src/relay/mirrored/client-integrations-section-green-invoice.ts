// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `ClientIntegrationsSectionGreenInvoice`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  ClientIntegrationsSectionGreenInvoiceQuery,
  ClientIntegrationsSectionGreenInvoiceQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const clientIntegrationsSectionGreenInvoiceQuery: MirroredQuery<
  ClientIntegrationsSectionGreenInvoiceQuery,
  ClientIntegrationsSectionGreenInvoiceQueryVariables
> = graphql`
  query ClientIntegrationsSectionGreenInvoiceQuery($clientId: UUID!) {
    greenInvoiceClient(clientId: $clientId) {
      businessId
      greenInvoiceId
      country {
        id
        name
      }
      emails
      name
      phone
      taxId
      address
      city
      zip
      fax
      mobile
    }
  }
`;
