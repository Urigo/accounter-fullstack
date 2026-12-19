import {
  EditDiscussionMessageDocument,
  type EditDiscussionMessageMutation,
  type EditDiscussionMessageMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation EditDiscussionMessage($messageId: UUID!, $content: String!) {
    editDiscussionMessage(messageId: $messageId, content: $content) {
      id
    }
  }
`;

type EditDiscussionMessageResult = EditDiscussionMessageMutation['editDiscussionMessage'];

type UseEditDiscussionMessage = {
  fetching: boolean;
  /** Resolves to the discussion, or to nothing when the message was not edited (the user was told). */
  editDiscussionMessage: (
    variables: EditDiscussionMessageMutationVariables,
  ) => Promise<EditDiscussionMessageResult | void>;
};

const NOTIFICATION_ID = 'editDiscussionMessage';

// An update: no dedupe, so a message can go from text A to B and back to A.
export const useEditDiscussionMessage = (): UseEditDiscussionMessage => {
  const { fetching, execute } = useApiMutation({
    document: EditDiscussionMessageDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.messageId}`,
    loadingMessage: t('Saving message'),
    errorMessage: t('Error saving the message'),
    select: data => data.editDiscussionMessage,
    successToast: { description: t('Message was edited') },
  });

  return {
    fetching,
    editDiscussionMessage: execute,
  };
};
