import { graphql } from 'react-relay';
import type { InsertMiscExpenseInput } from '../gql/schema-types.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseInsertMiscExpensesMutation } from '../relay/__generated__/UseInsertMiscExpensesMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

type Variables = { chargeId: string; expenses: InsertMiscExpenseInput[] };

const mutation: MutationNode<WithVariables<UseInsertMiscExpensesMutation, Variables>> = graphql`
  mutation UseInsertMiscExpensesMutation($chargeId: UUID!, $expenses: [InsertMiscExpenseInput!]!) {
    insertMiscExpenses(chargeId: $chargeId, expenses: $expenses) {
      id
    }
  }
`;

type UseInsertMiscExpenses = {
  fetching: boolean;
  insertMiscExpenses: (
    variables: Variables,
  ) => Promise<UseInsertMiscExpensesMutation['response']['insertMiscExpenses'] | void>;
};

const NOTIFICATION_ID = 'insertMiscExpenses';

export const useInsertMiscExpenses = (): UseInsertMiscExpenses => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Inserting misc expenses'),
    errorMessage: t('Error creating misc expense'),
    select: data => data.insertMiscExpenses,
    successToast: { description: t('Misc expenses were added') },
  });

  return {
    fetching,
    insertMiscExpenses: execute,
  };
};
