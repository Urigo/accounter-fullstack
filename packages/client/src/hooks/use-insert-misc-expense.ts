import { graphql } from 'react-relay';
import type { InsertMiscExpenseInput } from '../gql/schema-types.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseInsertMiscExpenseMutation } from '../relay/__generated__/UseInsertMiscExpenseMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

type Variables = { chargeId: string; fields: InsertMiscExpenseInput };

const mutation: MutationNode<WithVariables<UseInsertMiscExpenseMutation, Variables>> = graphql`
  mutation UseInsertMiscExpenseMutation($chargeId: UUID!, $fields: InsertMiscExpenseInput!) {
    insertMiscExpense(chargeId: $chargeId, fields: $fields) {
      id
    }
  }
`;

type UseInsertMiscExpense = {
  fetching: boolean;
  insertMiscExpense: (
    variables: Variables,
  ) => Promise<UseInsertMiscExpenseMutation['response']['insertMiscExpense'] | void>;
};

const NOTIFICATION_ID = 'insertMiscExpense';

export const useInsertMiscExpense = (): UseInsertMiscExpense => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    mutation,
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
