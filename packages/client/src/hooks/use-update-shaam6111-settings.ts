import {
  UpdateShaam6111SettingsDocument,
  type UpdateShaam6111SettingsMutation,
  type UpdateShaam6111SettingsMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateShaam6111Settings(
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
    variables: UpdateShaam6111SettingsMutationVariables,
  ) => Promise<UpdateShaam6111SettingsMutation['updateShaam6111Settings'] | void>;
};

export const useUpdateShaam6111Settings = (): UseUpdateShaam6111Settings => {
  const { fetching, execute } = useApiMutation({
    document: UpdateShaam6111SettingsDocument,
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
