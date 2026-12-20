import {
  DeleteEmployeeLeaveBalanceDocument,
  SetEmployeeLeaveBalanceDocument,
  type DeleteEmployeeLeaveBalanceMutationVariables,
  type SetEmployeeLeaveBalanceMutationVariables,
} from '../gql/graphql.js';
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
    loadingMessage: 'Saving leave balance',
    errorMessage: 'Error saving leave balance',
    select: (): true => true,
    successToast: (_, variables) => ({
      description: `Balance at the end of ${variables.input.asOfMonth} saved`,
    }),
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useDeleteEmployeeLeaveBalance(): Mutation<DeleteEmployeeLeaveBalanceMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: DeleteEmployeeLeaveBalanceDocument,
    notificationId: variables => `deleteEmployeeLeaveBalance-${variables.employeeId}`,
    loadingMessage: 'Removing leave balance',
    errorMessage: 'Error removing leave balance',
    select: data => data.deleteEmployeeLeaveBalance,
    successToast: (_, variables) => ({
      description: `Balance of ${variables.asOfMonth} removed`,
    }),
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}
