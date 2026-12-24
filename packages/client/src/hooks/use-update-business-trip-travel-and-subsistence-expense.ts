import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateBusinessTripTravelAndSubsistenceExpenseMutation } from '../relay/__generated__/UseUpdateBusinessTripTravelAndSubsistenceExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateBusinessTripTravelAndSubsistenceExpenseMutation> = graphql`
  mutation UseUpdateBusinessTripTravelAndSubsistenceExpenseMutation(
    $fields: UpdateBusinessTripTravelAndSubsistenceExpenseInput!
  ) {
    updateBusinessTripTravelAndSubsistenceExpense(fields: $fields)
  }
`;

type UseUpdateBusinessTripTravelAndSubsistenceExpense = {
  fetching: boolean;
  updateBusinessTripTravelAndSubsistenceExpense: (
    variables: UseUpdateBusinessTripTravelAndSubsistenceExpenseMutation['variables'],
  ) => Promise<
    | UseUpdateBusinessTripTravelAndSubsistenceExpenseMutation['response']['updateBusinessTripTravelAndSubsistenceExpense']
    | void
  >;
};

const NOTIFICATION_ID = 'updateBusinessTripTravelAndSubsistenceExpense';

export const useUpdateBusinessTripTravelAndSubsistenceExpense =
  (): UseUpdateBusinessTripTravelAndSubsistenceExpense => {
    // TODO: add authentication
    // TODO: add local data update method after update

    const { fetching, execute } = useApiMutation({
      mutation,
      notificationId: NOTIFICATION_ID,
      loadingMessage: t('Updating trip travel&subsistence expense'),
      errorMessage: t('Error updating business trip travel&subsistence expense'),
      select: data => data.updateBusinessTripTravelAndSubsistenceExpense,
      successToast: { description: t('Business trip travel&subsistence expense was updated') },
    });

    return {
      fetching,
      updateBusinessTripTravelAndSubsistenceExpense: execute,
    };
  };
