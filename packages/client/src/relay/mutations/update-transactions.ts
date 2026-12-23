import { graphql } from 'react-relay';
import type { UpdateTransactionsMutation } from '../__generated__/UpdateTransactionsMutation.graphql.js';
import type { useUpdateTransactions } from '../../hooks/use-update-transactions.js';
import { t } from '../../i18n/index.js';
import { useRelayApiMutation } from './use-relay-api-mutation.js';

const mutation = graphql`
  mutation UpdateTransactionsMutation($transactionIds: [UUID!]!, $fields: UpdateTransactionInput!) {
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

type UseUpdateTransactions = ReturnType<typeof useUpdateTransactions>;

const joinIds = (transactionIds: readonly string[] | string): string =>
  Array.isArray(transactionIds) ? transactionIds.join(', ') : String(transactionIds);

/**
 * `useUpdateTransactions` through Relay. It hands back the transactions' ids only: the row that
 * called it reads its charge again (`onChange`).
 */
export const useUpdateTransactionsRelay: typeof useUpdateTransactions = () => {
  const { fetching, execute } = useRelayApiMutation<
    UpdateTransactionsMutation,
    'updateTransactions',
    string[]
  >({
    mutation,
    notificationId: variables => `updateTransactions-${joinIds(variables.transactionIds)}`,
    loadingMessage: t('Updating Transactions'),
    errorMessage: variables =>
      t('Error updating transactions ID [{ids}]', { ids: joinIds(variables.transactionIds) }),
    commonErrorPath: 'updateTransactions',
    select: data => {
      const result = data.updateTransactions;
      if (result.__typename !== 'UpdatedTransactionsSuccessfulResult') {
        throw new Error('Unexpected result');
      }
      return result.transactions.flatMap(transaction => (transaction.id ? [transaction.id] : []));
    },
    successToast: { description: t('Transactions updated') },
  });
  return {
    fetching,
    updateTransactions: execute as unknown as UseUpdateTransactions['updateTransactions'],
  };
};
