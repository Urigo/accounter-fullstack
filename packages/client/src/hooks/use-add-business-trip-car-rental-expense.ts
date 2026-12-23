import {
  AddBusinessTripCarRentalExpenseDocument,
  type AddBusinessTripCarRentalExpenseMutation,
  type AddBusinessTripCarRentalExpenseMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation AddBusinessTripCarRentalExpense($fields: AddBusinessTripCarRentalExpenseInput!) {
    addBusinessTripCarRentalExpense(fields: $fields)
  }
`;

type UseAddBusinessTripCarRentalExpense = {
  fetching: boolean;
  addBusinessTripCarRentalExpense: (
    variables: AddBusinessTripCarRentalExpenseMutationVariables,
  ) => Promise<AddBusinessTripCarRentalExpenseMutation['addBusinessTripCarRentalExpense'] | void>;
};

const NOTIFICATION_ID = 'addBusinessTripCarRentalExpense';

export const useAddBusinessTripCarRentalExpense = (): UseAddBusinessTripCarRentalExpense => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    document: AddBusinessTripCarRentalExpenseDocument,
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
