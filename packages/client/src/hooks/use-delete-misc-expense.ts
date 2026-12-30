import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteMiscExpenseMutation } from '../relay/__generated__/UseDeleteMiscExpenseMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteMiscExpenseMutation> = graphql`
  mutation UseDeleteMiscExpenseMutation($id: UUID!) {
    deleteMiscExpense(id: $id)
  }
`;

type UseDeleteMiscExpense = {
  fetching: boolean;
  deleteMiscExpense: (
    variables: UseDeleteMiscExpenseMutation['variables'],
  ) => Promise<UseDeleteMiscExpenseMutation['response']['deleteMiscExpense'] | void>;
};

const NOTIFICATION_ID = 'deleteMiscExpense';

export const useDeleteMiscExpense = (): UseDeleteMiscExpense => {
  // TODO: add authentication
  // TODO: add local data update method after deletion

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.id}`,
    loadingMessage: t('Deleting misc expense'),
    errorMessage: t('Error deleting misc expense'),
    select: data => data.deleteMiscExpense,
    successToast: { description: t('Misc expense was deleted successfully') },
  });

  return {
    fetching,
    deleteMiscExpense: execute,
  };
};
