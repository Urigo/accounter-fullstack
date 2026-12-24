import { graphql } from 'react-relay';
import { useOnDiscussionsChanged } from '../components/charges/discussions/discussion-changes.js';
import type { UseOpenIssuesCountQuery } from '../relay/__generated__/UseOpenIssuesCountQuery.graphql.js';
import { useSectionQuery } from '../relay/section-query.js';

const query = graphql`
  query UseOpenIssuesCountQuery {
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
  const [{ data }, refetch] = useSectionQuery<UseOpenIssuesCountQuery>(
    query,
    {},
    { pause, quiet: true },
  );
  useOnDiscussionsChanged(refetch);
  return data?.discussionCounts.openIssues ?? 0;
}
