import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateBusinessTripFlightsExpenseMutation } from '../relay/__generated__/UseUpdateBusinessTripFlightsExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateBusinessTripFlightsExpenseMutation> = graphql`
  mutation UseUpdateBusinessTripFlightsExpenseMutation(
    $fields: UpdateBusinessTripFlightsExpenseInput!
  ) {
    updateBusinessTripFlightsExpense(fields: $fields)
  }
`;

type UseUpdateBusinessTripFlightsExpense = {
  fetching: boolean;
  updateBusinessTripFlightsExpense: (
    variables: UseUpdateBusinessTripFlightsExpenseMutation['variables'],
  ) => Promise<
    | UseUpdateBusinessTripFlightsExpenseMutation['response']['updateBusinessTripFlightsExpense']
    | void
  >;
};

const NOTIFICATION_ID = 'updateBusinessTripFlightsExpense';

export const useUpdateBusinessTripFlightsExpense = (): UseUpdateBusinessTripFlightsExpense => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Updating trip flights expense'),
    errorMessage: t('Error updating business trip flights expense'),
    select: data => data.updateBusinessTripFlightsExpense,
    successToast: { description: t('Business trip flights expense was updated') },
  });

  return {
    fetching,
    updateBusinessTripFlightsExpense: execute,
  };
};
