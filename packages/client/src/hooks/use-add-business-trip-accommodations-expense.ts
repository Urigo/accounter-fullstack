import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseAddBusinessTripAccommodationsExpenseMutation } from '../relay/__generated__/UseAddBusinessTripAccommodationsExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAddBusinessTripAccommodationsExpenseMutation> = graphql`
  mutation UseAddBusinessTripAccommodationsExpenseMutation(
    $fields: AddBusinessTripAccommodationsExpenseInput!
  ) {
    addBusinessTripAccommodationsExpense(fields: $fields)
  }
`;

type UseAddBusinessTripAccommodationsExpense = {
  fetching: boolean;
  addBusinessTripAccommodationsExpense: (
    variables: UseAddBusinessTripAccommodationsExpenseMutation['variables'],
  ) => Promise<
    | UseAddBusinessTripAccommodationsExpenseMutation['response']['addBusinessTripAccommodationsExpense']
    | void
  >;
};

const NOTIFICATION_ID = 'addBusinessTripAccommodationsExpense';

export const useAddBusinessTripAccommodationsExpense =
  (): UseAddBusinessTripAccommodationsExpense => {
    // TODO: add authentication
    // TODO: add local data update method after update

    const { fetching, execute } = useApiMutation({
      mutation,
      dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
      notificationId: NOTIFICATION_ID,
      loadingMessage: t('Adding Business Trip Accommodations Expense'),
      errorMessage: t('Error adding business trip accommodations expense'),
      select: data => data.addBusinessTripAccommodationsExpense,
      successToast: { description: t('Business trip accommodations expense added') },
    });

    return {
      fetching,
      addBusinessTripAccommodationsExpense: execute,
    };
  };
