import { graphql } from 'react-relay';
import type { UpdateContractInput } from '../gql/schema-types.js';
import { t } from '../i18n/index.js';
import type { UseUpdateContractMutation } from '../relay/__generated__/UseUpdateContractMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

type Variables = { contractId: string; input: UpdateContractInput };

const mutation: MutationNode<WithVariables<UseUpdateContractMutation, Variables>> = graphql`
  mutation UseUpdateContractMutation($contractId: UUID!, $input: UpdateContractInput!) {
    updateContract(contractId: $contractId, input: $input) {
      id
    }
  }
`;

type Contract = UseUpdateContractMutation['response']['updateContract'];

type UseUpdateContract = {
  updating: boolean;
  updateContract: (variables: Variables) => Promise<Contract | void>;
};

const NOTIFICATION_ID = 'updateContract';

export const useUpdateContract = (): UseUpdateContract => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.contractId}`,
    loadingMessage: t('Updating contract'),
    errorMessage: variables =>
      t('Error updating contract ID [{contractId}]', { contractId: variables.contractId }),
    commonErrorPath: 'updateContract',
    select: data => data.updateContract,
    successToast: { description: t('Contract updated') },
  });

  return {
    updating: fetching,
    updateContract: execute,
  };
};
