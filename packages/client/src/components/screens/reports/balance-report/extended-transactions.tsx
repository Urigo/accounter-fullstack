import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { X } from 'lucide-react';
import { useQuery } from 'urql';
import { DownloadCSV } from '@/components/transactions-table/download-csv.js';
import { BalanceReportExtendedTransactionsDocument } from '../../../../gql/graphql.js';
import { t } from '../../../../i18n/index.js';
import { itemDiscussionsOf } from '../../../charges/discussions/discussion-counter.js';
import {
  ItemDiscussionsDialog,
  type DiscussionTarget,
} from '../../../charges/discussions/item-discussions-dialog.js';
import { AccounterLoader } from '../../../common/index.js';
import { TransactionsTable } from '../../../transactions-table/index.js';
import { Button } from '../../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../../ui/card.js';
import type { PeriodInfo } from './index.js';
import { PeriodSummary } from './period-summary.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query BalanceReportExtendedTransactions($transactionIDs: [UUID!]!) {
    transactionsByIDs(transactionIDs: $transactionIDs) {
      id
      discussionSummary {
        total
        open
      }
      ...TransactionForTransactionsTableFields
      ...TransactionToDownloadForTransactionsTableFields
    }
  }
`;

type ExtendedTransactionsCardProps = {
  periodInfo?: PeriodInfo;
  onCloseExtendedTransactions: () => void;
};

export const ExtendedTransactionsCard = ({
  periodInfo,
  onCloseExtendedTransactions,
}: ExtendedTransactionsCardProps): ReactElement => {
  const transactionsMeta = periodInfo?.transactions;
  const transactionIDs = useMemo(() => {
    if (!transactionsMeta || transactionsMeta.length === 0) {
      return [];
    }
    const spreadList = [...transactionsMeta];
    return spreadList
      .sort((a, b) => Math.abs(b.amountUsd.raw) - Math.abs(a.amountUsd.raw))
      .map(transaction => transaction.id);
  }, [transactionsMeta]);

  const [{ data, fetching }, refetchTransactions] = useQuery({
    query: BalanceReportExtendedTransactionsDocument,
    variables: {
      transactionIDs,
    },
    pause: transactionIDs.length === 0,
  });

  useEffect(() => {
    if (transactionIDs.length > 0) {
      refetchTransactions();
    }
  }, [transactionIDs, refetchTransactions]);

  const transactions = useMemo(() => {
    if (data?.transactionsByIDs) {
      return transactionIDs
        .map(id => data?.transactionsByIDs.find(transaction => transaction.id === id))
        .filter(Boolean) as NonNullable<(typeof data.transactionsByIDs)[number]>[];
    }
    return [];
  }, [data, transactionIDs]);

  // The counter on a row opens that transaction's discussions. The dialog is outside the card's
  // content, which gives way to a loader while the transactions are read again.
  const [discussionTarget, setDiscussionTarget] = useState<DiscussionTarget | null>(null);
  const openTransactionDiscussions = useCallback(
    (transactionId: string): void =>
      setDiscussionTarget({ kind: 'transaction', id: transactionId }),
    [],
  );
  const closeDiscussions = useCallback((): void => setDiscussionTarget(null), []);
  const onDiscussionChange = useCallback(
    (): void => refetchTransactions({ requestPolicy: 'network-only' }),
    [refetchTransactions],
  );
  const discussions = useMemo(
    () => itemDiscussionsOf(data?.transactionsByIDs ?? [], openTransactionDiscussions),
    [data, openTransactionDiscussions],
  );

  return (
    <Card className="mt-5 w-full">
      <ItemDiscussionsDialog
        target={discussionTarget}
        onClose={closeDiscussions}
        onChange={onDiscussionChange}
      />
      {fetching ? (
        <AccounterLoader />
      ) : (
        <>
          <CardHeader>
            <CardTitle className="flex justify-between">
              <span>{t('{period} Transactions', { period: periodInfo?.period ?? '' })}</span>
              <div className="flex flex-row gap-2 items-center">
                <DownloadCSV rawTransactions={transactions} />
                <Button variant="link" onClick={onCloseExtendedTransactions}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <PeriodSummary periodInfo={periodInfo} />
            <TransactionsTable transactionsProps={transactions} discussions={discussions} />
          </CardContent>
        </>
      )}
    </Card>
  );
};
