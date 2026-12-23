import { CreateContractDocument, type CreateContractMutationVariables } from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation CreateContract($input: CreateContractInput!) {
    createContract(input: $input) {
      id
    }
  }
`;

type UseCreateContract = {
  creating: boolean;
  createContract: (variables: CreateContractMutationVariables) => Promise<void>;
};

const NOTIFICATION_ID = 'createContract';

export const useCreateContract = (): UseCreateContract => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    document: CreateContractDocument,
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
