import { useCallback } from 'react';
import { LedgerUnlockDocument, type LedgerUnlockMutationVariables } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation LedgerUnlock($date: TimelessDate!, $reason: String!) {
    unlockLedger(date: $date, reason: $reason)
  }
`;

type UseLedgerUnlock = {
  fetching: boolean;
  ledgerUnlock: (variables: LedgerUnlockMutationVariables) => Promise<boolean>;
};

const NOTIFICATION_ID = 'ledgerUnlock';

export const useLedgerUnlock = (): UseLedgerUnlock => {
  const { fetching, execute } = useApiMutation({
    document: LedgerUnlockDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.date}`,
    loadingMessage: t('Reopening ledger'),
    errorMessage: t('Error reopening ledger'),
    select: data => data.unlockLedger,
    successToast: { description: t('Ledger was reopened') },
  });

  const ledgerUnlock = useCallback(
    async (variables: LedgerUnlockMutationVariables) => (await execute(variables)) ?? false,
    [execute],
  );

  return {
    fetching,
    ledgerUnlock,
  };
};
