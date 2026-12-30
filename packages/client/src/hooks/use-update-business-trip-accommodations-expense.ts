import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateBusinessTripAccommodationsExpenseMutation } from '../relay/__generated__/UseUpdateBusinessTripAccommodationsExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateBusinessTripAccommodationsExpenseMutation> = graphql`
  mutation UseUpdateBusinessTripAccommodationsExpenseMutation(
    $fields: UpdateBusinessTripAccommodationsExpenseInput!
  ) {
    updateBusinessTripAccommodationsExpense(fields: $fields)
  }
`;

type UseUpdateBusinessTripAccommodationsExpense = {
  fetching: boolean;
  updateBusinessTripAccommodationsExpense: (
    variables: UseUpdateBusinessTripAccommodationsExpenseMutation['variables'],
  ) => Promise<
    | UseUpdateBusinessTripAccommodationsExpenseMutation['response']['updateBusinessTripAccommodationsExpense']
    | void
  >;
};

const NOTIFICATION_ID = 'updateBusinessTripAccommodationsExpense';

export const useUpdateBusinessTripAccommodationsExpense =
  (): UseUpdateBusinessTripAccommodationsExpense => {
    // TODO: add authentication
    // TODO: add local data update method after update

    const { fetching, execute } = useApiMutation({
      mutation,
      notificationId: NOTIFICATION_ID,
      loadingMessage: t('Updating trip accommodations expense'),
      errorMessage: t('Error updating business trip accommodations expense'),
      select: data => data.updateBusinessTripAccommodationsExpense,
      successToast: { description: t('Business trip accommodations expense was updated') },
    });

    return {
      fetching,
      updateBusinessTripAccommodationsExpense: execute,
    };
  };
