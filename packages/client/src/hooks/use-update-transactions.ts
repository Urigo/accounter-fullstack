import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateTransactionsMutation } from '../relay/__generated__/UseUpdateTransactionsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateTransactionsMutation> = graphql`
  mutation UseUpdateTransactionsMutation(
    $transactionIds: [UUID!]!
    $fields: UpdateTransactionInput!
  ) {
    updateTransactions(transactionIds: $transactionIds, fields: $fields) {
      __typename
      ... on UpdatedTransactionsSuccessfulResult {
        transactions {
          ... on Transaction {
            id
          }
        }
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type UseUpdateTransactions = {
  fetching: boolean;
  updateTransactions: (
    variables: UseUpdateTransactionsMutation['variables'],
  ) => Promise<string[] | void>;
};

const NOTIFICATION_ID = 'updateTransactions';

export const useUpdateTransactions = (): UseUpdateTransactions => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.transactionIds.join(', ')}`,
    loadingMessage: t('Updating Transactions'),
    errorMessage: variables =>
      t('Error updating transactions ID [{ids}]', { ids: variables.transactionIds.join(', ') }),
    commonErrorPath: 'updateTransactions',
    select: data => data.updateTransactions.transactions.flatMap(({ id }) => id ?? []),
    successToast: { description: t('Transactions updated') },
  });

  return {
    fetching,
    updateTransactions: execute,
  };
};
