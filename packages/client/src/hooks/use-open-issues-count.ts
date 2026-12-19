import { useCallback } from 'react';
import { useQuery } from 'urql';
import { useOnDiscussionsChanged } from '../components/charges/discussions/discussion-changes.js';
import { DiscussionOpenIssuesDocument } from '../gql/graphql.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../providers/urql-error-handler.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query DiscussionOpenIssues {
    discussionCounts {
      openIssues
    }
  }
`;

/**
 * How many issues are open across the businesses the member reads (V4), read again whenever a
 * discussion changes anywhere in the app. Zero until the count arrives, and when it cannot be
 * read: a count in the header is not worth an error toast. `pause` holds the read back (the header
 * waits for the page to load first).
 */
export function useOpenIssuesCount({ pause = false }: { pause?: boolean } = {}): number {
  const [{ data }, refetch] = useQuery({
    query: DiscussionOpenIssuesDocument,
    context: SUPPRESS_ERROR_TOAST_CONTEXT,
    pause,
  });
  useOnDiscussionsChanged(useCallback(() => refetch({ requestPolicy: 'network-only' }), [refetch]));
  return data?.discussionCounts.openIssues ?? 0;
}
