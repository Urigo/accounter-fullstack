import { useCallback } from 'react';
import { UpdateTagDocument, type UpdateTagMutationVariables } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateTag($tagId: UUID!, $fields: UpdateTagFieldsInput!) {
    updateTag(id: $tagId, fields: $fields)
  }
`;

type UseUpdateTag = {
  fetching: boolean;
  updateTag: (variables: UpdateTagMutationVariables) => Promise<boolean>;
};

const NOTIFICATION_ID = 'updateTag';

export const useUpdateTag = (): UseUpdateTag => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    document: UpdateTagDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.tagId}`,
    loadingMessage: t('Updating Tag...'),
    errorMessage: variables => t('Error updating tag ID [{tagId}]', { tagId: variables.tagId }),
    commonErrorPath: 'updateTag',
    select: data => data.updateTag,
    successToast: { description: t('Tag updated') },
  });

  const updateTag = useCallback(
    async (variables: UpdateTagMutationVariables) => (await execute(variables)) ?? false,
    [execute],
  );

  return {
    fetching,
    updateTag,
  };
};
