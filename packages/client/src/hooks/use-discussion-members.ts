import { useQuery } from 'urql';
import { DiscussionMembersDocument } from '../gql/graphql.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query DiscussionMembers($businessId: UUID!) {
    discussionMembers(businessId: $businessId) {
      userId
      name
    }
  }
`;

type UseDiscussionMembers = {
  /** The current owners and accountants of the business; undefined until they arrive. */
  members: { userId: string; name: string }[] | undefined;
  fetching: boolean;
  error: Error | undefined;
};

/**
 * The people who can be mentioned in a business's discussions. It fetches when it is called, so
 * call it only once the writer asks for the list; the answer in the cache shows at once, and is
 * read again.
 */
export function useDiscussionMembers(businessId: string): UseDiscussionMembers {
  const [{ data, fetching, error }] = useQuery({
    query: DiscussionMembersDocument,
    variables: { businessId },
    requestPolicy: 'cache-and-network',
  });
  return { members: data?.discussionMembers, fetching, error };
}
