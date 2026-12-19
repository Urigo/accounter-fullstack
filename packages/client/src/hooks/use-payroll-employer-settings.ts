import {
  UpdatePayrollEmployerSettingsDocument,
  type UpdatePayrollEmployerSettingsMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdatePayrollEmployerSettings($input: PayrollEmployerSettingsInput!) {
    updatePayrollEmployerSettings(input: $input) {
      id
      ...PayrollEmployerSettingsFields
    }
  }
`;

/** Saves the employer's payroll registrations (owner only). A field left out is cleared. */
export function useUpdatePayrollEmployerSettings(): {
  fetching: boolean;
  /** Resolves to true when the server accepted the settings. */
  execute: (variables: UpdatePayrollEmployerSettingsMutationVariables) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    document: UpdatePayrollEmployerSettingsDocument,
    notificationId: 'updatePayrollEmployerSettings',
    loadingMessage: t('Saving payroll settings'),
    errorMessage: t('Error saving the payroll settings'),
    select: (): true => true,
    successToast: { description: t('Payroll settings saved') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}
