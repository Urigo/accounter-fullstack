import { useCallback } from 'react';
import type { TimelessDateString } from '@/helpers/index.js';
import { CreateDepositDocument, type Currency } from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation CreateDeposit(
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
    document: CreateDepositDocument,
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
