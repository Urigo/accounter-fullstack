import {
  AddBusinessTripTravelAndSubsistenceExpenseDocument,
  type AddBusinessTripTravelAndSubsistenceExpenseMutation,
  type AddBusinessTripTravelAndSubsistenceExpenseMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation AddBusinessTripTravelAndSubsistenceExpense(
    $fields: AddBusinessTripTravelAndSubsistenceExpenseInput!
  ) {
    addBusinessTripTravelAndSubsistenceExpense(fields: $fields)
  }
`;

type UseAddBusinessTripTravelAndSubsistenceExpense = {
  fetching: boolean;
  addBusinessTripTravelAndSubsistenceExpense: (
    variables: AddBusinessTripTravelAndSubsistenceExpenseMutationVariables,
  ) => Promise<
    | AddBusinessTripTravelAndSubsistenceExpenseMutation['addBusinessTripTravelAndSubsistenceExpense']
    | void
  >;
};

const NOTIFICATION_ID = 'addBusinessTripTravelAndSubsistenceExpense';

export const useAddBusinessTripTravelAndSubsistenceExpense =
  (): UseAddBusinessTripTravelAndSubsistenceExpense => {
    // TODO: add authentication
    // TODO: add local data update method after update

    const { fetching, execute } = useApiMutation({
      document: AddBusinessTripTravelAndSubsistenceExpenseDocument,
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
