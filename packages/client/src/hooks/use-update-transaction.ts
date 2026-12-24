import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateTransactionMutation } from '../relay/__generated__/UseUpdateTransactionMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateTransactionMutation> = graphql`
  mutation UseUpdateTransactionMutation($transactionId: UUID!, $fields: UpdateTransactionInput!) {
    updateTransaction(transactionId: $transactionId, fields: $fields) {
      __typename
      ... on Transaction {
        id
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type UseUpdateTransaction = {
  fetching: boolean;
  updateTransaction: (variables: UseUpdateTransactionMutation['variables']) => Promise<{
    readonly id?: string;
  } | void>;
};

const NOTIFICATION_ID = 'updateTransaction';

export const useUpdateTransaction = (): UseUpdateTransaction => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.transactionId}`,
    loadingMessage: t('Updating Transaction'),
    errorMessage: variables =>
      t('Error updating transaction ID [{transactionId}]', {
        transactionId: variables.transactionId,
      }),
    commonErrorPath: 'updateTransaction',
    select: data => data.updateTransaction,
    successToast: { description: t('Transaction updated') },
  });

  return {
    fetching,
    updateTransaction: execute,
  };
};
