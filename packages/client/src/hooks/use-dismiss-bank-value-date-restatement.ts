import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseDismissBankValueDateRestatementMutation } from '../relay/__generated__/UseDismissBankValueDateRestatementMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDismissBankValueDateRestatementMutation> = graphql`
  mutation UseDismissBankValueDateRestatementMutation($id: UUID!) {
    dismissBankValueDateRestatement(id: $id)
  }
`;

type UseDismissBankValueDateRestatement = {
  fetching: boolean;
  dismiss: (variables: UseDismissBankValueDateRestatementMutation['variables']) => Promise<boolean>;
};

export const useDismissBankValueDateRestatement = (): UseDismissBankValueDateRestatement => {
  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `dismissBankValueDateRestatement-${variables.id}`,
    loadingMessage: t('Dismissing...'),
    errorMessage: () => t('Error dismissing the value date note'),
    select: data => data.dismissBankValueDateRestatement,
  });

  const dismiss = useCallback(
    async (variables: UseDismissBankValueDateRestatementMutation['variables']) =>
      (await execute(variables)) ?? false,
    [execute],
  );

  return { fetching, dismiss };
};
