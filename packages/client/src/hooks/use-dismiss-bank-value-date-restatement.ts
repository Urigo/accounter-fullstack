import { useCallback } from 'react';
import {
  DismissBankValueDateRestatementDocument,
  type DismissBankValueDateRestatementMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation DismissBankValueDateRestatement($id: UUID!) {
    dismissBankValueDateRestatement(id: $id)
  }
`;

type UseDismissBankValueDateRestatement = {
  fetching: boolean;
  dismiss: (variables: DismissBankValueDateRestatementMutationVariables) => Promise<boolean>;
};

export const useDismissBankValueDateRestatement = (): UseDismissBankValueDateRestatement => {
  const { fetching, execute } = useApiMutation({
    document: DismissBankValueDateRestatementDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `dismissBankValueDateRestatement-${variables.id}`,
    loadingMessage: t('Dismissing...'),
    errorMessage: () => t('Error dismissing the value date note'),
    select: data => data.dismissBankValueDateRestatement,
  });

  const dismiss = useCallback(
    async (variables: DismissBankValueDateRestatementMutationVariables) =>
      (await execute(variables)) ?? false,
    [execute],
  );

  return { fetching, dismiss };
};
