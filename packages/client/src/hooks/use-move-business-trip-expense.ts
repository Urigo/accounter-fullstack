import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseMoveBusinessTripExpenseMutation } from '../relay/__generated__/UseMoveBusinessTripExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseMoveBusinessTripExpenseMutation> = graphql`
  mutation UseMoveBusinessTripExpenseMutation(
    $expenseId: UUID!
    $category: BusinessTripExpenseCategories!
  ) {
    moveBusinessTripExpense(businessTripExpenseId: $expenseId, category: $category)
  }
`;

/** Lists a trip expense under another category, such as a rented car among the daily costs. */
export function useMoveBusinessTripExpense(): {
  fetching: boolean;
  moveBusinessTripExpense: (
    variables: UseMoveBusinessTripExpenseMutation['variables'],
  ) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `moveBusinessTripExpense-${variables.expenseId}`,
    loadingMessage: t('Moving the expense'),
    errorMessage: t('Could not move the expense'),
    select: data => data.moveBusinessTripExpense,
    successToast: { description: t('The expense was moved') },
  });

  return {
    fetching,
    moveBusinessTripExpense: async variables => !!(await execute(variables)),
  };
}
