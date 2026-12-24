import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateBusinessTripOtherExpenseMutation } from '../relay/__generated__/UseUpdateBusinessTripOtherExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateBusinessTripOtherExpenseMutation> = graphql`
  mutation UseUpdateBusinessTripOtherExpenseMutation(
    $fields: UpdateBusinessTripOtherExpenseInput!
  ) {
    updateBusinessTripOtherExpense(fields: $fields)
  }
`;

type UseUpdateBusinessTripOtherExpense = {
  fetching: boolean;
  updateBusinessTripOtherExpense: (
    variables: UseUpdateBusinessTripOtherExpenseMutation['variables'],
  ) => Promise<
    UseUpdateBusinessTripOtherExpenseMutation['response']['updateBusinessTripOtherExpense'] | void
  >;
};

const NOTIFICATION_ID = 'updateBusinessTripOtherExpense';

export const useUpdateBusinessTripOtherExpense = (): UseUpdateBusinessTripOtherExpense => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Updating business trip "other" expense'),
    errorMessage: t('Error updating business trip "other" expense'),
    select: data => data.updateBusinessTripOtherExpense,
    successToast: { description: t('Business trip "other" expense was updated') },
  });

  return {
    fetching,
    updateBusinessTripOtherExpense: execute,
  };
};
