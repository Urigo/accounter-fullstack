import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateDepreciationSettingsMutation } from '../relay/__generated__/UseUpdateDepreciationSettingsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateDepreciationSettingsMutation> = graphql`
  mutation UseUpdateDepreciationSettingsMutation($context: AdminContextInput!) {
    updateAdminContext(context: $context) {
      id
    }
  }
`;

type UseUpdateDepreciationSettings = {
  fetching: boolean;
  updateDepreciationSettings: (
    variables: UseUpdateDepreciationSettingsMutation['variables'],
  ) => Promise<UseUpdateDepreciationSettingsMutation['response']['updateAdminContext'] | void>;
};

export const useUpdateDepreciationSettings = (): UseUpdateDepreciationSettings => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'updateDepreciationSettings',
    loadingMessage: t('Saving depreciation settings'),
    errorMessage: t('Error saving depreciation settings'),
    select: data => data.updateAdminContext,
    successToast: { description: t('Depreciation settings were saved') },
  });

  return { fetching, updateDepreciationSettings: execute };
};
