import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteTagMutation } from '../relay/__generated__/UseDeleteTagMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

/** `name` is for the notifications; the server is sent the id alone. */
type DeleteTagVariables = { tagId: string; name: string };

const mutation: MutationNode<WithVariables<UseDeleteTagMutation, DeleteTagVariables>> = graphql`
  mutation UseDeleteTagMutation($tagId: UUID!) {
    deleteTag(id: $tagId)
  }
`;

/** The tag name is only used for the notifications, so it rides along with the variables. */
type UseDeleteTag = {
  fetching: boolean;
  deleteTag: (variables: DeleteTagVariables) => Promise<void>;
};

const NOTIFICATION_ID = 'deleteTag';

export const useDeleteTag = (): UseDeleteTag => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.tagId}`,
    loadingMessage: variables => t('Deleting tag [{name}]', { name: variables.name }),
    errorMessage: variables => t('Error deleting new tag [{name}]', { name: variables.name }),
    select: () => void 0,
    successToast: (_result, variables) => ({
      title: t('Tag Deleted'),
      description: t('[{name}] tag was successfully removed', { name: variables.name }),
    }),
  });

  return {
    fetching,
    deleteTag: execute,
  };
};
