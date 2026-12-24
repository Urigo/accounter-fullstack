import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseReplyToDiscussionMutation } from '../relay/__generated__/UseReplyToDiscussionMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseReplyToDiscussionMutation> = graphql`
  mutation UseReplyToDiscussionMutation($input: ReplyToDiscussionInput!) {
    replyToDiscussion(input: $input) {
      id
    }
  }
`;

type ReplyToDiscussionResult = UseReplyToDiscussionMutation['response']['replyToDiscussion'];

type UseReplyToDiscussion = {
  fetching: boolean;
  /** Resolves to the discussion, or to nothing when the reply was not added (the user was told). */
  replyToDiscussion: (
    variables: UseReplyToDiscussionMutation['variables'],
  ) => Promise<ReplyToDiscussionResult | void>;
};

const NOTIFICATION_ID = 'replyToDiscussion';

export const useReplyToDiscussion = (): UseReplyToDiscussion => {
  const { fetching, execute } = useApiMutation({
    mutation,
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
