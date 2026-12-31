import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseReopenDiscussionMutation } from '../relay/__generated__/UseReopenDiscussionMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseReopenDiscussionMutation> = graphql`
  mutation UseReopenDiscussionMutation($discussionId: UUID!) {
    reopenDiscussion(discussionId: $discussionId) {
      id
    }
  }
`;

type ReopenDiscussionResult = UseReopenDiscussionMutation['response']['reopenDiscussion'];

type UseReopenDiscussion = {
  fetching: boolean;
  /** Resolves to the discussion, or to nothing when it was not reopened (the user was told). */
  reopenDiscussion: (
    variables: UseReopenDiscussionMutation['variables'],
  ) => Promise<ReopenDiscussionResult | void>;
};

const NOTIFICATION_ID = 'reopenDiscussion';

// A state change, safe to repeat: no dedupe.
export const useReopenDiscussion = (): UseReopenDiscussion => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.discussionId}`,
    loadingMessage: t('Reopening issue'),
    errorMessage: t('Error reopening the issue'),
    select: data => data.reopenDiscussion,
    successToast: { description: t('Issue was reopened') },
  });

  return {
    fetching,
    reopenDiscussion: execute,
  };
};
