import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseAddBusinessTripCarRentalExpenseMutation } from '../relay/__generated__/UseAddBusinessTripCarRentalExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAddBusinessTripCarRentalExpenseMutation> = graphql`
  mutation UseAddBusinessTripCarRentalExpenseMutation(
    $fields: AddBusinessTripCarRentalExpenseInput!
  ) {
    addBusinessTripCarRentalExpense(fields: $fields)
  }
`;

type UseAddBusinessTripCarRentalExpense = {
  fetching: boolean;
  addBusinessTripCarRentalExpense: (
    variables: UseAddBusinessTripCarRentalExpenseMutation['variables'],
  ) => Promise<
    UseAddBusinessTripCarRentalExpenseMutation['response']['addBusinessTripCarRentalExpense'] | void
  >;
};

const NOTIFICATION_ID = 'addBusinessTripCarRentalExpense';

export const useAddBusinessTripCarRentalExpense = (): UseAddBusinessTripCarRentalExpense => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Adding car rental expense...'),
    errorMessage: t('Error adding business trip car rental expense'),
    select: data => data.addBusinessTripCarRentalExpense,
    successToast: { description: t('Car rental expense added') },
  });

  return {
    fetching,
    addBusinessTripCarRentalExpense: execute,
  };
};
