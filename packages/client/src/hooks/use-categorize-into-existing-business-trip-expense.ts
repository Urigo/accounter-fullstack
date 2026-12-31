import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCategorizeIntoExistingBusinessTripExpenseMutation } from '../relay/__generated__/UseCategorizeIntoExistingBusinessTripExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCategorizeIntoExistingBusinessTripExpenseMutation> = graphql`
  mutation UseCategorizeIntoExistingBusinessTripExpenseMutation(
    $fields: CategorizeIntoExistingBusinessTripExpenseInput!
  ) {
    categorizeIntoExistingBusinessTripExpense(fields: $fields)
  }
`;

type UseCategorizeIntoExistingBusinessTripExpense = {
  fetching: boolean;
  categorizeIntoExistingBusinessTripExpense: (
    variables: UseCategorizeIntoExistingBusinessTripExpenseMutation['variables'],
  ) => Promise<
    | UseCategorizeIntoExistingBusinessTripExpenseMutation['response']['categorizeIntoExistingBusinessTripExpense']
    | void
  >;
};

const NOTIFICATION_ID = 'categorizeIntoExistingBusinessTripExpense';

export const useCategorizeIntoExistingBusinessTripExpense =
  (): UseCategorizeIntoExistingBusinessTripExpense => {
    // TODO: add authentication
    // TODO: add local data update method after update

    const { fetching, execute } = useApiMutation({
      mutation,
      dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
      notificationId: NOTIFICATION_ID,
      loadingMessage: t('Updating business trip expense category'),
      errorMessage: t('Error updating business trip expense category'),
      select: data => data.categorizeIntoExistingBusinessTripExpense,
      successToast: { description: t('Business trip expense category was updated') },
    });

    return {
      fetching,
      categorizeIntoExistingBusinessTripExpense: execute,
    };
  };
