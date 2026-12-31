import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseEmployeeLeaveBalancesDeleteEmployeeLeaveBalanceMutation } from '../relay/__generated__/UseEmployeeLeaveBalancesDeleteEmployeeLeaveBalanceMutation.graphql.js';
import type { UseEmployeeLeaveBalancesSetEmployeeLeaveBalanceMutation } from '../relay/__generated__/UseEmployeeLeaveBalancesSetEmployeeLeaveBalanceMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const setEmployeeLeaveBalanceMutation: MutationNode<UseEmployeeLeaveBalancesSetEmployeeLeaveBalanceMutation> = graphql`
  mutation UseEmployeeLeaveBalancesSetEmployeeLeaveBalanceMutation(
    $input: EmployeeLeaveBalanceInput!
  ) {
    setEmployeeLeaveBalance(input: $input) {
      id
      asOfMonth
    }
  }
`;

const deleteEmployeeLeaveBalanceMutation: MutationNode<UseEmployeeLeaveBalancesDeleteEmployeeLeaveBalanceMutation> = graphql`
  mutation UseEmployeeLeaveBalancesDeleteEmployeeLeaveBalanceMutation(
    $employeeId: UUID!
    $asOfMonth: String!
  ) {
    deleteEmployeeLeaveBalance(employeeId: $employeeId, asOfMonth: $asOfMonth)
  }
`;

type Mutation<TVariables> = {
  fetching: boolean;
  /** Resolves to true when the change was saved. */
  execute: (variables: TVariables) => Promise<boolean>;
};

export function useSetEmployeeLeaveBalance(): Mutation<
  UseEmployeeLeaveBalancesSetEmployeeLeaveBalanceMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: setEmployeeLeaveBalanceMutation,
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

export function useDeleteEmployeeLeaveBalance(): Mutation<
  UseEmployeeLeaveBalancesDeleteEmployeeLeaveBalanceMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: deleteEmployeeLeaveBalanceMutation,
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
