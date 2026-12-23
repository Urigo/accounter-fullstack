import {
  CreateFinancialAccountDocument,
  type CreateFinancialAccountMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation CreateFinancialAccount($input: CreateFinancialAccountInput!) {
    createFinancialAccount(input: $input) {
      id
    }
  }
`;

type UseCreateFinancialAccount = {
  creating: boolean;
  createFinancialAccount: (variables: CreateFinancialAccountMutationVariables) => Promise<void>;
};

const NOTIFICATION_ID = 'createFinancialAccount';

export const useCreateFinancialAccount = (): UseCreateFinancialAccount => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    document: CreateFinancialAccountDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.input.name}`,
    loadingMessage: t('Creating account'),
    errorMessage: variables =>
      t('Error creating new account "{name}"', { name: variables.input.name }),
    select: () => void 0,
    successToast: (_result, variables) => ({
      description: t('Financial Account {name} was successfully created', {
        name: variables.input.name,
      }),
    }),
  });

  return {
    creating: fetching,
    createFinancialAccount: execute,
  };
};
