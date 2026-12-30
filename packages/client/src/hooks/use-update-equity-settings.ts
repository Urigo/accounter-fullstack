import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateEquitySettingsMutation } from '../relay/__generated__/UseUpdateEquitySettingsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateEquitySettingsMutation> = graphql`
  mutation UseUpdateEquitySettingsMutation($context: AdminContextInput!) {
    updateAdminContext(context: $context) {
      id
    }
  }
`;

type UseUpdateEquitySettings = {
  fetching: boolean;
  updateEquitySettings: (
    variables: UseUpdateEquitySettingsMutation['variables'],
  ) => Promise<UseUpdateEquitySettingsMutation['response']['updateAdminContext'] | void>;
};

export const useUpdateEquitySettings = (): UseUpdateEquitySettings => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'updateEquitySettings',
    loadingMessage: t('Saving equity settings'),
    errorMessage: t('Error saving equity settings'),
    select: data => data.updateAdminContext,
    successToast: { description: t('Equity settings were saved') },
  });

  return { fetching, updateEquitySettings: execute };
};
