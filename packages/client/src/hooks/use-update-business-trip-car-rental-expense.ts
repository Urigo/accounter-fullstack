import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateBusinessTripCarRentalExpenseMutation } from '../relay/__generated__/UseUpdateBusinessTripCarRentalExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateBusinessTripCarRentalExpenseMutation> = graphql`
  mutation UseUpdateBusinessTripCarRentalExpenseMutation(
    $fields: UpdateBusinessTripCarRentalExpenseInput!
  ) {
    updateBusinessTripCarRentalExpense(fields: $fields)
  }
`;

type UseUpdateBusinessTripCarRentalExpense = {
  fetching: boolean;
  updateBusinessTripCarRentalExpense: (
    variables: UseUpdateBusinessTripCarRentalExpenseMutation['variables'],
  ) => Promise<
    | UseUpdateBusinessTripCarRentalExpenseMutation['response']['updateBusinessTripCarRentalExpense']
    | void
  >;
};

const NOTIFICATION_ID = 'updateBusinessTripCarRentalExpense';

export const useUpdateBusinessTripCarRentalExpense = (): UseUpdateBusinessTripCarRentalExpense => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Updating trip car rental expense'),
    errorMessage: t('Error updating business trip car rental expense'),
    select: data => data.updateBusinessTripCarRentalExpense,
    successToast: { description: t('Business trip car rental expense was updated') },
  });

  return {
    fetching,
    updateBusinessTripCarRentalExpense: execute,
  };
};
