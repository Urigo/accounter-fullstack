import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateSortCodeMutation } from '../relay/__generated__/UseUpdateSortCodeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

export const updateSortCodeMutation: MutationNode<UseUpdateSortCodeMutation> = graphql`
  mutation UseUpdateSortCodeMutation($key: Int!, $fields: UpdateSortCodeFieldsInput!) {
    updateSortCode(key: $key, fields: $fields)
  }
`;

type UseUpdateSortCode = {
  fetching: boolean;
  updateSortCode: (variables: UseUpdateSortCodeMutation['variables']) => Promise<boolean>;
};

const NOTIFICATION_ID = 'updateSortCode';

export const useUpdateSortCode = (): UseUpdateSortCode => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation: updateSortCodeMutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.key}`,
    loadingMessage: t('Updating Sort Code...'),
    errorMessage: variables => t('Error updating sort code ID [{key}]', { key: variables.key }),
    commonErrorPath: 'updateSortCode',
    select: data => data.updateSortCode,
    successToast: { description: t('SortCode updated') },
  });

  const updateSortCode = useCallback(
    async (variables: UseUpdateSortCodeMutation['variables']) =>
      (await execute(variables)) ?? false,
    [execute],
  );

  return {
    fetching,
    updateSortCode,
  };
};
