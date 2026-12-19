import {
  InsertMiscExpenseDocument,
  type InsertMiscExpenseMutation,
  type InsertMiscExpenseMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation InsertMiscExpense($chargeId: UUID!, $fields: InsertMiscExpenseInput!) {
    insertMiscExpense(chargeId: $chargeId, fields: $fields) {
      id
    }
  }
`;

type UseInsertMiscExpense = {
  fetching: boolean;
  insertMiscExpense: (
    variables: InsertMiscExpenseMutationVariables,
  ) => Promise<InsertMiscExpenseMutation['insertMiscExpense'] | void>;
};

const NOTIFICATION_ID = 'insertMiscExpense';

export const useInsertMiscExpense = (): UseInsertMiscExpense => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    document: InsertMiscExpenseDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Creating misc expense'),
    errorMessage: t('Error creating misc expense'),
    select: data => data.insertMiscExpense,
    successToast: { description: t('Misc expense was created') },
  });

  return {
    fetching,
    insertMiscExpense: execute,
  };
};
