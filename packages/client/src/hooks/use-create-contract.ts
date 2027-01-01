import { graphql } from 'react-relay';
import type { CreateContractInput } from '../gql/schema-types.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCreateContractMutation } from '../relay/__generated__/UseCreateContractMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';
import { notifyContractsChanged } from './use-on-contracts-changed.js';

type Variables = { input: CreateContractInput };

const mutation: MutationNode<WithVariables<UseCreateContractMutation, Variables>> = graphql`
  mutation UseCreateContractMutation($input: CreateContractInput!) {
    createContract(input: $input) {
      id
      client {
        id
        originalBusiness {
          id
          name
        }
      }
    }
  }
`;

type Contract = UseCreateContractMutation['response']['createContract'];

type UseCreateContract = {
  creating: boolean;
  /** Resolves to nothing when it failed, which was then reported. */
  createContract: (variables: Variables) => Promise<Contract | void>;
};

const NOTIFICATION_ID = 'createContract';

export const useCreateContract = (): UseCreateContract => {
  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.input.clientId}`,
    loadingMessage: t('Creating contract'),
    errorMessage: t('Error creating the contract'),
    select: data => data.createContract,
    successToast: contract => ({
      description: t('Contract created for {name}', {
        name: contract.client.originalBusiness.name,
      }),
    }),
    onSuccess: notifyContractsChanged,
  });

  return {
    creating: fetching,
    createContract: execute,
  };
};
