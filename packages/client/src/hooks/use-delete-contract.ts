import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteContractMutation } from '../relay/__generated__/UseDeleteContractMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteContractMutation> = graphql`
  mutation UseDeleteContractMutation($contractId: UUID!) {
    deleteContract(id: $contractId)
  }
`;

type UseDeleteContract = {
  fetching: boolean;
  deleteContract: (variables: UseDeleteContractMutation['variables']) => Promise<boolean>;
};

const NOTIFICATION_ID = 'deleteContract';

export const useDeleteContract = (): UseDeleteContract => {
  // TODO: add authentication
  // TODO: add local data delete method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.contractId}`,
    loadingMessage: t('Deleting contract'),
    errorMessage: variables =>
      t('Error deleting contract ID [{contractId}]', { contractId: variables.contractId }),
    select: data => {
      if (data.deleteContract === false) {
        throw new Error('Unsuccessful deletion');
      }
      return data.deleteContract;
    },
    successToast: { description: t('Contract was deleted') },
  });

  const deleteContract = useCallback(
    async (variables: UseDeleteContractMutation['variables']) =>
      (await execute(variables)) ?? false,
    [execute],
  );

  return {
    fetching,
    deleteContract,
  };
};
