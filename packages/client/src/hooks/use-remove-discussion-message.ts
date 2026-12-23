import {
  RemoveDiscussionMessageDocument,
  type RemoveDiscussionMessageMutation,
  type RemoveDiscussionMessageMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation RemoveDiscussionMessage($messageId: UUID!) {
    removeDiscussionMessage(messageId: $messageId) {
      id
    }
  }
`;

type RemoveDiscussionMessageResult = RemoveDiscussionMessageMutation['removeDiscussionMessage'];

type UseRemoveDiscussionMessage = {
  fetching: boolean;
  /** Resolves to the discussion, or to nothing when the message was not removed (the user was told). */
  removeDiscussionMessage: (
    variables: RemoveDiscussionMessageMutationVariables,
  ) => Promise<RemoveDiscussionMessageResult | void>;
};

const NOTIFICATION_ID = 'removeDiscussionMessage';

// A delete: removing a message twice changes nothing, so no dedupe.
export const useRemoveDiscussionMessage = (): UseRemoveDiscussionMessage => {
  const { fetching, execute } = useApiMutation({
    document: RemoveDiscussionMessageDocument,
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
