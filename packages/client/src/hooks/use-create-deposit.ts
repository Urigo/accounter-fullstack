import { useCallback } from 'react';
import { graphql } from 'react-relay';
import type { TimelessDateString } from '@/helpers/index.js';
import { type Currency } from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCreateDepositMutation } from '../relay/__generated__/UseCreateDepositMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCreateDepositMutation> = graphql`
  mutation UseCreateDepositMutation(
    $name: String!
    $currency: Currency!
    $openDate: TimelessDate!
    $accountId: UUID
  ) {
    createDeposit(name: $name, currency: $currency, openDate: $openDate, accountId: $accountId) {
      id
      currency
      isOpen
    }
  }
`;

type CreateDepositVars = {
  name: string;
  currency: Currency;
  openDate: TimelessDateString;
  accountId?: string;
};

type UseCreateDeposit = {
  creating: boolean;
  createDeposit: (variables: CreateDepositVars) => Promise<string | null>;
};

const NOTIFICATION_ID = 'createDeposit';

export const useCreateDeposit = (): UseCreateDeposit => {
  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables =>
      `${NOTIFICATION_ID}-${variables.name}-${variables.currency}-${variables.openDate}-${variables.accountId ?? 'noAccount'}`,
    loadingMessage: t('Creating deposit'),
    errorMessage: variables => t('Error creating new deposit {name}', { name: variables.name }),
    select: data => data.createDeposit,
    successToast: deposit => ({
      title: t('Deposit created'),
      description: t('Deposit {id} ({currency}) created successfully', {
        id: deposit.id,
        currency: String(deposit.currency),
      }),
    }),
  });

  const createDeposit = useCallback(
    async (variables: CreateDepositVars) => (await execute(variables))?.id ?? null,
    [execute],
  );

  return {
    creating: fetching,
    createDeposit,
  };
};
