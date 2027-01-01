import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSplitBusinessTripExpenseMutation } from '../relay/__generated__/UseSplitBusinessTripExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSplitBusinessTripExpenseMutation> = graphql`
  mutation UseSplitBusinessTripExpenseMutation(
    $expenseId: UUID!
    $shares: [BusinessTripExpenseShareInput!]!
  ) {
    splitBusinessTripExpense(expenseId: $expenseId, shares: $shares) {
      portion
    }
  }
`;

/** Says which travellers an expense was for; an empty list goes back to the usual split. */
export function useSplitBusinessTripExpense(): {
  fetching: boolean;
  splitBusinessTripExpense: (
    variables: UseSplitBusinessTripExpenseMutation['variables'],
  ) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'splitBusinessTripExpense',
    loadingMessage: t('Saving the split'),
    errorMessage: t('Could not split the expense'),
    select: data => data.splitBusinessTripExpense,
    successToast: { description: t('The split was saved') },
  });

  return {
    fetching,
    splitBusinessTripExpense: async variables => !!(await execute(variables)),
  };
}
