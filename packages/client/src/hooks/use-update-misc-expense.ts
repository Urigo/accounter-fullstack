import { graphql } from 'react-relay';
import type { UpdateMiscExpenseInput } from '../gql/schema-types.js';
import { t } from '../i18n/index.js';
import type { UseUpdateMiscExpenseMutation } from '../relay/__generated__/UseUpdateMiscExpenseMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

type Variables = { id: string; fields: UpdateMiscExpenseInput };

const mutation: MutationNode<WithVariables<UseUpdateMiscExpenseMutation, Variables>> = graphql`
  mutation UseUpdateMiscExpenseMutation($id: UUID!, $fields: UpdateMiscExpenseInput!) {
    updateMiscExpense(id: $id, fields: $fields) {
      id
    }
  }
`;

type UseUpdateMiscExpense = {
  fetching: boolean;
  updateMiscExpense: (
    variables: Variables,
  ) => Promise<UseUpdateMiscExpenseMutation['response']['updateMiscExpense'] | void>;
};

const NOTIFICATION_ID = 'updateMiscExpense';

export const useUpdateMiscExpense = (): UseUpdateMiscExpense => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.id}`,
    loadingMessage: t('Update Misc Expense'),
    errorMessage: variables => t('Error updating misc expense ID [{id}]', { id: variables.id }),
    commonErrorPath: 'updateMiscExpense',
    select: data => data.updateMiscExpense,
    successToast: { description: t('Misc expense was updated') },
  });

  return {
    fetching,
    updateMiscExpense: execute,
  };
};
