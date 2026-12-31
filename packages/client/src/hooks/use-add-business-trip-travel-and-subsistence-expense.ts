import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseAddBusinessTripTravelAndSubsistenceExpenseMutation } from '../relay/__generated__/UseAddBusinessTripTravelAndSubsistenceExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAddBusinessTripTravelAndSubsistenceExpenseMutation> = graphql`
  mutation UseAddBusinessTripTravelAndSubsistenceExpenseMutation(
    $fields: AddBusinessTripTravelAndSubsistenceExpenseInput!
  ) {
    addBusinessTripTravelAndSubsistenceExpense(fields: $fields)
  }
`;

type UseAddBusinessTripTravelAndSubsistenceExpense = {
  fetching: boolean;
  addBusinessTripTravelAndSubsistenceExpense: (
    variables: UseAddBusinessTripTravelAndSubsistenceExpenseMutation['variables'],
  ) => Promise<
    | UseAddBusinessTripTravelAndSubsistenceExpenseMutation['response']['addBusinessTripTravelAndSubsistenceExpense']
    | void
  >;
};

const NOTIFICATION_ID = 'addBusinessTripTravelAndSubsistenceExpense';

export const useAddBusinessTripTravelAndSubsistenceExpense =
  (): UseAddBusinessTripTravelAndSubsistenceExpense => {
    // TODO: add authentication
    // TODO: add local data update method after update

    const { fetching, execute } = useApiMutation({
      mutation,
      dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
      notificationId: NOTIFICATION_ID,
      loadingMessage: t('Adding trip travel&subsistence expense'),
      errorMessage: t('Error adding business trip travel&subsistence expense'),
      select: data => data.addBusinessTripTravelAndSubsistenceExpense,
      successToast: { description: t('Business trip travel&subsistence expense was added') },
    });

    return {
      fetching,
      addBusinessTripTravelAndSubsistenceExpense: execute,
    };
  };
