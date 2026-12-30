import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseRemoveDiscussionMessageMutation } from '../relay/__generated__/UseRemoveDiscussionMessageMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseRemoveDiscussionMessageMutation> = graphql`
  mutation UseRemoveDiscussionMessageMutation($messageId: UUID!) {
    removeDiscussionMessage(messageId: $messageId) {
      id
    }
  }
`;

type RemoveDiscussionMessageResult =
  UseRemoveDiscussionMessageMutation['response']['removeDiscussionMessage'];

type UseRemoveDiscussionMessage = {
  fetching: boolean;
  /** Resolves to the discussion, or to nothing when the message was not removed (the user was told). */
  removeDiscussionMessage: (
    variables: UseRemoveDiscussionMessageMutation['variables'],
  ) => Promise<RemoveDiscussionMessageResult | void>;
};

const NOTIFICATION_ID = 'removeDiscussionMessage';

// A delete: removing a message twice changes nothing, so no dedupe.
export const useRemoveDiscussionMessage = (): UseRemoveDiscussionMessage => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.messageId}`,
    loadingMessage: t('Removing message'),
    errorMessage: t('Error removing the message'),
    select: data => data.removeDiscussionMessage,
    successToast: { description: t('Message was removed') },
  });

  return {
    fetching,
    removeDiscussionMessage: execute,
  };
};
