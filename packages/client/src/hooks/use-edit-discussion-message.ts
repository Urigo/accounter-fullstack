import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseEditDiscussionMessageMutation } from '../relay/__generated__/UseEditDiscussionMessageMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseEditDiscussionMessageMutation> = graphql`
  mutation UseEditDiscussionMessageMutation($messageId: UUID!, $content: String!) {
    editDiscussionMessage(messageId: $messageId, content: $content) {
      id
    }
  }
`;

type EditDiscussionMessageResult =
  UseEditDiscussionMessageMutation['response']['editDiscussionMessage'];

type UseEditDiscussionMessage = {
  fetching: boolean;
  /** Resolves to the discussion, or to nothing when the message was not edited (the user was told). */
  editDiscussionMessage: (
    variables: UseEditDiscussionMessageMutation['variables'],
  ) => Promise<EditDiscussionMessageResult | void>;
};

const NOTIFICATION_ID = 'editDiscussionMessage';

// An update: no dedupe, so a message can go from text A to B and back to A.
export const useEditDiscussionMessage = (): UseEditDiscussionMessage => {
  const { fetching, execute } = useApiMutation({
    mutation,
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
