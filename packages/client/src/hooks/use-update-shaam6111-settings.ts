import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateShaam6111SettingsMutation } from '../relay/__generated__/UseUpdateShaam6111SettingsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateShaam6111SettingsMutation> = graphql`
  mutation UseUpdateShaam6111SettingsMutation(
    $businessId: UUID
    $year: Int!
    $header: Shaam6111HeaderInput
    $taxAdjustmentOverrides: [Shaam6111LineOverrideInput!]
  ) {
    updateShaam6111Settings(
      businessId: $businessId
      year: $year
      header: $header
      taxAdjustmentOverrides: $taxAdjustmentOverrides
    )
  }
`;

type UseUpdateShaam6111Settings = {
  fetching: boolean;
  updateShaam6111Settings: (
    variables: UseUpdateShaam6111SettingsMutation['variables'],
  ) => Promise<UseUpdateShaam6111SettingsMutation['response']['updateShaam6111Settings'] | void>;
};

export const useUpdateShaam6111Settings = (): UseUpdateShaam6111Settings => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables =>
      `updateShaam6111Settings-${variables.businessId}-${variables.year}`,
    loadingMessage: t('Saving 6111 settings'),
    errorMessage: t('Error saving 6111 settings'),
    select: data => data.updateShaam6111Settings,
    successToast: { description: t('6111 settings saved') },
  });

  return {
    fetching,
    updateShaam6111Settings: execute,
  };
};
