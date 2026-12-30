import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseAddBusinessTripOtherExpenseMutation } from '../relay/__generated__/UseAddBusinessTripOtherExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAddBusinessTripOtherExpenseMutation> = graphql`
  mutation UseAddBusinessTripOtherExpenseMutation($fields: AddBusinessTripOtherExpenseInput!) {
    addBusinessTripOtherExpense(fields: $fields)
  }
`;

type UseAddBusinessTripOtherExpense = {
  fetching: boolean;
  addBusinessTripOtherExpense: (
    variables: UseAddBusinessTripOtherExpenseMutation['variables'],
  ) => Promise<
    UseAddBusinessTripOtherExpenseMutation['response']['addBusinessTripOtherExpense'] | void
  >;
};

const NOTIFICATION_ID = 'addBusinessTripOtherExpense';

export const useAddBusinessTripOtherExpense = (): UseAddBusinessTripOtherExpense => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Adding trip "other" expense'),
    errorMessage: t('Error adding business trip "other" expense'),
    select: data => data.addBusinessTripOtherExpense,
    successToast: { description: t('Business trip "other" expense was added') },
  });

  return {
    fetching,
    addBusinessTripOtherExpense: execute,
  };
};
