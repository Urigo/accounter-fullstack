import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseLedgerUnlockMutation } from '../relay/__generated__/UseLedgerUnlockMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseLedgerUnlockMutation> = graphql`
  mutation UseLedgerUnlockMutation($date: TimelessDate!, $reason: String!) {
    unlockLedger(date: $date, reason: $reason)
  }
`;

type UseLedgerUnlock = {
  fetching: boolean;
  ledgerUnlock: (variables: UseLedgerUnlockMutation['variables']) => Promise<boolean>;
};

const NOTIFICATION_ID = 'ledgerUnlock';

export const useLedgerUnlock = (): UseLedgerUnlock => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.date}`,
    loadingMessage: t('Reopening ledger'),
    errorMessage: t('Error reopening ledger'),
    select: data => data.unlockLedger,
    successToast: { description: t('Ledger was reopened') },
  });

  const ledgerUnlock = useCallback(
    async (variables: UseLedgerUnlockMutation['variables']) => (await execute(variables)) ?? false,
    [execute],
  );

  return {
    fetching,
    ledgerUnlock,
  };
};
