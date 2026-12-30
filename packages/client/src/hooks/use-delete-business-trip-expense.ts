import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteBusinessTripExpenseMutation } from '../relay/__generated__/UseDeleteBusinessTripExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteBusinessTripExpenseMutation> = graphql`
  mutation UseDeleteBusinessTripExpenseMutation($businessTripExpenseId: UUID!) {
    deleteBusinessTripExpense(businessTripExpenseId: $businessTripExpenseId)
  }
`;

type UseDeleteBusinessTripExpense = {
  fetching: boolean;
  deleteBusinessTripExpense: (
    variables: UseDeleteBusinessTripExpenseMutation['variables'],
  ) => Promise<
    UseDeleteBusinessTripExpenseMutation['response']['deleteBusinessTripExpense'] | void
  >;
};

const NOTIFICATION_ID = 'deleteBusinessTripExpense';

export const useDeleteBusinessTripExpense = (): UseDeleteBusinessTripExpense => {
  // TODO: add authentication
  // TODO: add local data delete method after delete

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.businessTripExpenseId}`,
    loadingMessage: t('Deleting trip expense'),
    errorMessage: t('Error deleting business trip expense'),
    select: data => data.deleteBusinessTripExpense,
    successToast: { description: t('Business trip expense was deleted') },
  });

  return {
    fetching,
    deleteBusinessTripExpense: execute,
  };
};
