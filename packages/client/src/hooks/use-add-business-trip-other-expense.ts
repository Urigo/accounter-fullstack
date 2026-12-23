import {
  AddBusinessTripOtherExpenseDocument,
  type AddBusinessTripOtherExpenseMutation,
  type AddBusinessTripOtherExpenseMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation AddBusinessTripOtherExpense($fields: AddBusinessTripOtherExpenseInput!) {
    addBusinessTripOtherExpense(fields: $fields)
  }
`;

type UseAddBusinessTripOtherExpense = {
  fetching: boolean;
  addBusinessTripOtherExpense: (
    variables: AddBusinessTripOtherExpenseMutationVariables,
  ) => Promise<AddBusinessTripOtherExpenseMutation['addBusinessTripOtherExpense'] | void>;
};

const NOTIFICATION_ID = 'addBusinessTripOtherExpense';

export const useAddBusinessTripOtherExpense = (): UseAddBusinessTripOtherExpense => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    document: AddBusinessTripOtherExpenseDocument,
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
