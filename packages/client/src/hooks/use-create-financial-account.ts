import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCreateFinancialAccountMutation } from '../relay/__generated__/UseCreateFinancialAccountMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCreateFinancialAccountMutation> = graphql`
  mutation UseCreateFinancialAccountMutation($input: CreateFinancialAccountInput!) {
    createFinancialAccount(input: $input) {
      id
    }
  }
`;

type UseCreateFinancialAccount = {
  creating: boolean;
  createFinancialAccount: (
    variables: UseCreateFinancialAccountMutation['variables'],
  ) => Promise<void>;
};

const NOTIFICATION_ID = 'createFinancialAccount';

export const useCreateFinancialAccount = (): UseCreateFinancialAccount => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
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
