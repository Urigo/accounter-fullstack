import {
  DeleteEmployeeLeaveBalanceDocument,
  SetEmployeeLeaveBalanceDocument,
  type DeleteEmployeeLeaveBalanceMutationVariables,
  type SetEmployeeLeaveBalanceMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetEmployeeLeaveBalance($input: EmployeeLeaveBalanceInput!) {
    setEmployeeLeaveBalance(input: $input) {
      id
      asOfMonth
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation DeleteEmployeeLeaveBalance($employeeId: UUID!, $asOfMonth: String!) {
    deleteEmployeeLeaveBalance(employeeId: $employeeId, asOfMonth: $asOfMonth)
  }
`;

type Mutation<TVariables> = {
  fetching: boolean;
  /** Resolves to true when the change was saved. */
  execute: (variables: TVariables) => Promise<boolean>;
};

export function useSetEmployeeLeaveBalance(): Mutation<SetEmployeeLeaveBalanceMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: SetEmployeeLeaveBalanceDocument,
    notificationId: variables => `setEmployeeLeaveBalance-${variables.input.employeeId}`,
    loadingMessage: t('Saving leave balance'),
    errorMessage: t('Error saving leave balance'),
    select: (): true => true,
    successToast: (_, variables) => ({
      description: t('Balance at the end of {month} saved', { month: variables.input.asOfMonth }),
    }),
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useDeleteEmployeeLeaveBalance(): Mutation<DeleteEmployeeLeaveBalanceMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: DeleteEmployeeLeaveBalanceDocument,
    notificationId: variables => `deleteEmployeeLeaveBalance-${variables.employeeId}`,
    loadingMessage: t('Removing leave balance'),
    errorMessage: t('Error removing leave balance'),
    select: data => data.deleteEmployeeLeaveBalance,
    successToast: (_, variables) => ({
      description: t('Balance of {month} removed', { month: variables.asOfMonth }),
    }),
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}
