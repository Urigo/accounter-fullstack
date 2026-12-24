import { graphql } from 'react-relay';
import type { CreateContractInput } from '../gql/schema-types.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCreateContractMutation } from '../relay/__generated__/UseCreateContractMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

type Variables = { input: CreateContractInput };

const mutation: MutationNode<WithVariables<UseCreateContractMutation, Variables>> = graphql`
  mutation UseCreateContractMutation($input: CreateContractInput!) {
    createContract(input: $input) {
      id
    }
  }
`;

type UseCreateContract = {
  creating: boolean;
  createContract: (variables: Variables) => Promise<void>;
};

const NOTIFICATION_ID = 'createContract';

export const useCreateContract = (): UseCreateContract => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.input.clientId}`,
    loadingMessage: t('Creating contract'),
    errorMessage: variables =>
      t('Error creating new contract for client[{clientId}]', {
        clientId: variables.input.clientId,
      }),
    select: () => void 0,
    successToast: (_result, variables) => ({
      description: t('Contract for client {clientId} was successfully created', {
        clientId: variables.input.clientId,
      }),
    }),
  });

  return {
    creating: fetching,
    createContract: execute,
  };
};
