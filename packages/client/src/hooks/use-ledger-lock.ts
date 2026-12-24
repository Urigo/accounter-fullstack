import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseLedgerLockMutation } from '../relay/__generated__/UseLedgerLockMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseLedgerLockMutation> = graphql`
  mutation UseLedgerLockMutation($date: TimelessDate!, $overrideReason: String) {
    lockLedgerRecords(date: $date, overrideReason: $overrideReason)
  }
`;

type UseLedgerLock = {
  fetching: boolean;
  ledgerLock: (variables: UseLedgerLockMutation['variables']) => Promise<boolean>;
};

const NOTIFICATION_ID = 'ledgerLock';

export const useLedgerLock = (): UseLedgerLock => {
  // TODO: add authentication
  // TODO: add local data update method after upload

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.date}`,
    loadingMessage: t('Locking ledger'),
    errorMessage: t('Error locking ledger'),
    commonErrorPath: 'lockLedgerRecords',
    select: data => {
      if (!data.lockLedgerRecords) {
        throw new Error('Server error');
      }
      return data.lockLedgerRecords;
    },
    successToast: { description: t('Ledger records were locked') },
  });

  const ledgerLock = useCallback(
    async (variables: UseLedgerLockMutation['variables']) => (await execute(variables)) ?? false,
    [execute],
  );

  return {
    fetching,
    ledgerLock,
  };
};
