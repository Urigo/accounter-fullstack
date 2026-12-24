import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateTagMutation } from '../relay/__generated__/UseUpdateTagMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateTagMutation> = graphql`
  mutation UseUpdateTagMutation($tagId: UUID!, $fields: UpdateTagFieldsInput!) {
    updateTag(id: $tagId, fields: $fields)
  }
`;

type UseUpdateTag = {
  fetching: boolean;
  updateTag: (variables: UseUpdateTagMutation['variables']) => Promise<boolean>;
};

const NOTIFICATION_ID = 'updateTag';

export const useUpdateTag = (): UseUpdateTag => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.tagId}`,
    loadingMessage: t('Updating Tag...'),
    errorMessage: variables => t('Error updating tag ID [{tagId}]', { tagId: variables.tagId }),
    commonErrorPath: 'updateTag',
    select: data => data.updateTag,
    successToast: { description: t('Tag updated') },
  });

  const updateTag = useCallback(
    async (variables: UseUpdateTagMutation['variables']) => (await execute(variables)) ?? false,
    [execute],
  );

  return {
    fetching,
    updateTag,
  };
};
