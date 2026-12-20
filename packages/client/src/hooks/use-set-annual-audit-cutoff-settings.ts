import {
  SetAnnualAuditCutoffSettingsDocument,
  type SetAnnualAuditCutoffSettingsMutation,
  type SetAnnualAuditCutoffSettingsMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetAnnualAuditCutoffSettings($input: SetAnnualAuditCutoffSettingsInput!) {
    setAnnualAuditCutoffSettings(input: $input) {
      id
      swingRatio
      swingMinimumAmount
      monthsAfterYearEnd
      materialityAmount
    }
  }
`;

type UseSetAnnualAuditCutoffSettings = {
  fetching: boolean;
  setCutoffSettings: (
    variables: SetAnnualAuditCutoffSettingsMutationVariables,
  ) => Promise<SetAnnualAuditCutoffSettingsMutation['setAnnualAuditCutoffSettings'] | void>;
};

const NOTIFICATION_ID = 'setAnnualAuditCutoffSettings';

/** Stores the business's thresholds for the cut-off and accruals step. */
export const useSetAnnualAuditCutoffSettings = (): UseSetAnnualAuditCutoffSettings => {
  const { fetching, execute } = useApiMutation({
    document: SetAnnualAuditCutoffSettingsDocument,
    notificationId: ({ input }) => `${NOTIFICATION_ID}-${input.ownerId}`,
    loadingMessage: 'Saving cut-off settings...',
    errorMessage: 'Error saving the cut-off settings',
    select: data => data.setAnnualAuditCutoffSettings,
    successToast: { title: 'Cut-off settings saved' },
  });

  return { fetching, setCutoffSettings: execute };
};
