// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `EmailIngestionLog`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type { EmailIngestionLogQuery, EmailIngestionLogQueryVariables } from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const emailIngestionLogQuery: MirroredQuery<
  EmailIngestionLogQuery,
  EmailIngestionLogQueryVariables
> = graphql`
  query EmailIngestionLogQuery(
    $businessId: UUID!
    $filter: EmailIngestionLogFilter
    $limit: Int
    $offset: Int
  ) {
    emailIngestionLog(businessId: $businessId, filter: $filter, limit: $limit, offset: $offset) {
      totalCount
      items {
        id
        correlationId
        receivedAt
        fromAddress
        fromName
        subject
        outcome
        reasonCode
        documentCount
        chargeId
        business {
          id
          name
        }
        treatment {
          skipped
          unreadable
          attachments {
            kept
            dropped
            droppedTypes
            skipped
            skippedTypes
          }
          body
          internalLinks {
            pattern
            status
            httpStatus
            documents
          }
          stripe {
            invoicesFound
            added
            failed
          }
        }
      }
    }
  }
`;
