import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseResolveDiscussionMutation } from '../relay/__generated__/UseResolveDiscussionMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseResolveDiscussionMutation> = graphql`
  mutation UseResolveDiscussionMutation($discussionId: UUID!) {
    resolveDiscussion(discussionId: $discussionId) {
      id
    }
  }
`;

type ResolveDiscussionResult = UseResolveDiscussionMutation['response']['resolveDiscussion'];

type UseResolveDiscussion = {
  fetching: boolean;
  /** Resolves to the discussion, or to nothing when it was not resolved (the user was told). */
  resolveDiscussion: (
    variables: UseResolveDiscussionMutation['variables'],
  ) => Promise<ResolveDiscussionResult | void>;
};

const NOTIFICATION_ID = 'resolveDiscussion';

// A state change, safe to repeat: no dedupe, so resolve, reopen, resolve goes through.
export const useResolveDiscussion = (): UseResolveDiscussion => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.discussionId}`,
    loadingMessage: t('Resolving issue'),
    errorMessage: t('Error resolving the issue'),
    select: data => data.resolveDiscussion,
    successToast: { description: t('Issue was resolved') },
  });

  return {
    fetching,
    resolveDiscussion: execute,
  };
};
