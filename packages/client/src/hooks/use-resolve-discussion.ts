import {
  ResolveDiscussionDocument,
  type ResolveDiscussionMutation,
  type ResolveDiscussionMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation ResolveDiscussion($discussionId: UUID!) {
    resolveDiscussion(discussionId: $discussionId) {
      id
    }
  }
`;

type ResolveDiscussionResult = ResolveDiscussionMutation['resolveDiscussion'];

type UseResolveDiscussion = {
  fetching: boolean;
  /** Resolves to the discussion, or to nothing when it was not resolved (the user was told). */
  resolveDiscussion: (
    variables: ResolveDiscussionMutationVariables,
  ) => Promise<ResolveDiscussionResult | void>;
};

const NOTIFICATION_ID = 'resolveDiscussion';

// A state change, safe to repeat: no dedupe, so resolve, reopen, resolve goes through.
export const useResolveDiscussion = (): UseResolveDiscussion => {
  const { fetching, execute } = useApiMutation({
    document: ResolveDiscussionDocument,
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
