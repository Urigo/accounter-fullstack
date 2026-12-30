import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UsePayrollEmployerSettingsMutation } from '../relay/__generated__/UsePayrollEmployerSettingsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UsePayrollEmployerSettingsMutation> = graphql`
  mutation UsePayrollEmployerSettingsMutation($input: PayrollEmployerSettingsInput!) {
    updatePayrollEmployerSettings(input: $input) {
      id
    }
  }
`;

/** Saves the employer's payroll registrations (owner only). A field left out is cleared. */
export function useUpdatePayrollEmployerSettings(): {
  fetching: boolean;
  /** Resolves to true when the server accepted the settings. */
  execute: (variables: UsePayrollEmployerSettingsMutation['variables']) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'updatePayrollEmployerSettings',
    loadingMessage: t('Saving payroll settings'),
    errorMessage: t('Error saving the payroll settings'),
    select: (): true => true,
    successToast: { description: t('Payroll settings saved') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}
