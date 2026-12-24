import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseAddBusinessTripFlightsExpenseMutation } from '../relay/__generated__/UseAddBusinessTripFlightsExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAddBusinessTripFlightsExpenseMutation> = graphql`
  mutation UseAddBusinessTripFlightsExpenseMutation($fields: AddBusinessTripFlightsExpenseInput!) {
    addBusinessTripFlightsExpense(fields: $fields)
  }
`;

type UseAddBusinessTripFlightsExpense = {
  fetching: boolean;
  addBusinessTripFlightsExpense: (
    variables: UseAddBusinessTripFlightsExpenseMutation['variables'],
  ) => Promise<
    UseAddBusinessTripFlightsExpenseMutation['response']['addBusinessTripFlightsExpense'] | void
  >;
};

const NOTIFICATION_ID = 'addBusinessTripFlightsExpense';

export const useAddBusinessTripFlightsExpense = (): UseAddBusinessTripFlightsExpense => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Adding business trip flight expense'),
    errorMessage: t('Error adding business trip flight expense'),
    select: data => data.addBusinessTripFlightsExpense,
    successToast: { description: t('Business trip flight expense added') },
  });

  return {
    fetching,
    addBusinessTripFlightsExpense: execute,
  };
};
