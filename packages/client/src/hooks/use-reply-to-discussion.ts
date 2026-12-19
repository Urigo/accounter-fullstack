import {
  ReplyToDiscussionDocument,
  type ReplyToDiscussionMutation,
  type ReplyToDiscussionMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation ReplyToDiscussion($input: ReplyToDiscussionInput!) {
    replyToDiscussion(input: $input) {
      id
    }
  }
`;

type ReplyToDiscussionResult = ReplyToDiscussionMutation['replyToDiscussion'];

type UseReplyToDiscussion = {
  fetching: boolean;
  /** Resolves to the discussion, or to nothing when the reply was not added (the user was told). */
  replyToDiscussion: (
    variables: ReplyToDiscussionMutationVariables,
  ) => Promise<ReplyToDiscussionResult | void>;
};

const NOTIFICATION_ID = 'replyToDiscussion';

export const useReplyToDiscussion = (): UseReplyToDiscussion => {
  const { fetching, execute } = useApiMutation({
    document: ReplyToDiscussionDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.input.discussionId}`,
    loadingMessage: t('Adding reply'),
    errorMessage: t('Error adding the reply'),
    select: data => data.replyToDiscussion,
    successToast: { description: t('Reply was added') },
  });

  return {
    fetching,
    replyToDiscussion: execute,
  };
};
