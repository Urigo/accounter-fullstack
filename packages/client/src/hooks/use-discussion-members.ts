import { graphql } from 'react-relay';
import type { UseDiscussionMembersQuery } from '../relay/__generated__/UseDiscussionMembersQuery.graphql.js';
import { useSectionQuery } from '../relay/section-query.js';

const query = graphql`
  query UseDiscussionMembersQuery($businessId: UUID!) {
    discussionMembers(businessId: $businessId) {
      userId
      name
    }
  }
`;

type UseDiscussionMembers = {
  /** The current owners and accountants of the business; undefined until they arrive. */
  members: readonly { userId: string; name: string }[] | undefined;
  fetching: boolean;
  error: Error | undefined;
};

/**
 * The people who can be mentioned in a business's discussions. It fetches when it is called, so
 * call it only once the writer asks for the list; the answer in the cache shows at once, and is
 * read again.
 */
export function useDiscussionMembers(businessId: string): UseDiscussionMembers {
  const [{ data, fetching, error }] = useSectionQuery<UseDiscussionMembersQuery>(query, {
    businessId,
  });
  return { members: data?.discussionMembers, fetching, error };
}
