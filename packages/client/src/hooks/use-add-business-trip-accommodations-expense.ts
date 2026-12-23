import {
  AddBusinessTripAccommodationsExpenseDocument,
  type AddBusinessTripAccommodationsExpenseMutation,
  type AddBusinessTripAccommodationsExpenseMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation AddBusinessTripAccommodationsExpense(
    $fields: AddBusinessTripAccommodationsExpenseInput!
  ) {
    addBusinessTripAccommodationsExpense(fields: $fields)
  }
`;

type UseAddBusinessTripAccommodationsExpense = {
  fetching: boolean;
  addBusinessTripAccommodationsExpense: (
    variables: AddBusinessTripAccommodationsExpenseMutationVariables,
  ) => Promise<
    AddBusinessTripAccommodationsExpenseMutation['addBusinessTripAccommodationsExpense'] | void
  >;
};

const NOTIFICATION_ID = 'addBusinessTripAccommodationsExpense';

export const useAddBusinessTripAccommodationsExpense =
  (): UseAddBusinessTripAccommodationsExpense => {
    // TODO: add authentication
    // TODO: add local data update method after update

    const { fetching, execute } = useApiMutation({
      document: AddBusinessTripAccommodationsExpenseDocument,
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
