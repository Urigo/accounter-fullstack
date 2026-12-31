import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCategorizeBusinessTripExpenseMutation } from '../relay/__generated__/UseCategorizeBusinessTripExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCategorizeBusinessTripExpenseMutation> = graphql`
  mutation UseCategorizeBusinessTripExpenseMutation($fields: CategorizeBusinessTripExpenseInput!) {
    categorizeBusinessTripExpense(fields: $fields)
  }
`;

type UseCategorizeBusinessTripExpense = {
  fetching: boolean;
  categorizeBusinessTripExpense: (
    variables: UseCategorizeBusinessTripExpenseMutation['variables'],
  ) => Promise<
    UseCategorizeBusinessTripExpenseMutation['response']['categorizeBusinessTripExpense'] | void
  >;
};

const NOTIFICATION_ID = 'categorizeBusinessTripExpense';

export const useCategorizeBusinessTripExpense = (): UseCategorizeBusinessTripExpense => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Updating trip expense category'),
    errorMessage: t('Error updating business trip expense category'),
    select: data => data.categorizeBusinessTripExpense,
    successToast: { description: t('Business trip expense category was updated') },
  });

  return {
    fetching,
    categorizeBusinessTripExpense: execute,
  };
};
