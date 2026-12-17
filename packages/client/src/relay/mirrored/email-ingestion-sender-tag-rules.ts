// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `EmailIngestionSenderTagRules`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  EmailIngestionSenderTagRulesQuery,
  EmailIngestionSenderTagRulesQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const emailIngestionSenderTagRulesQuery: MirroredQuery<
  EmailIngestionSenderTagRulesQuery,
  EmailIngestionSenderTagRulesQueryVariables
> = graphql`
  query EmailIngestionSenderTagRulesQuery($businessId: UUID) {
    emailIngestionSenderTagRules(businessId: $businessId) {
      id
      senderEmail
      isActive
      tag {
        id
        name
      }
    }
  }
`;
