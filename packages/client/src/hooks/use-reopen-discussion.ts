import {
  ReopenDiscussionDocument,
  type ReopenDiscussionMutation,
  type ReopenDiscussionMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation ReopenDiscussion($discussionId: UUID!) {
    reopenDiscussion(discussionId: $discussionId) {
      id
    }
  }
`;

type ReopenDiscussionResult = ReopenDiscussionMutation['reopenDiscussion'];

type UseReopenDiscussion = {
  fetching: boolean;
  /** Resolves to the discussion, or to nothing when it was not reopened (the user was told). */
  reopenDiscussion: (
    variables: ReopenDiscussionMutationVariables,
  ) => Promise<ReopenDiscussionResult | void>;
};

const NOTIFICATION_ID = 'reopenDiscussion';

// A state change, safe to repeat: no dedupe.
export const useReopenDiscussion = (): UseReopenDiscussion => {
  const { fetching, execute } = useApiMutation({
    document: ReopenDiscussionDocument,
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
