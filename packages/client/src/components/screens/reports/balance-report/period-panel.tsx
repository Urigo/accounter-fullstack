import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { t } from '../../../../i18n/index.js';
import type {
  BalanceReportFilters,
  PeriodPanelQuery,
} from '../../../../relay/__generated__/PeriodPanelQuery.graphql.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../../relay/section-query.js';
import { asUrqlFragment } from '../../../../relay/shared-fragment-data.js';
import { itemDiscussionsOf } from '../../../charges/discussions/discussion-counter.js';
import {
  ItemDiscussionsDialog,
  type DiscussionTarget,
} from '../../../charges/discussions/item-discussions-dialog.js';
import { DownloadCSV } from '../../../transactions-table/download-csv.js';
import { TransactionsTable } from '../../../transactions-table/index.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Button } from '../../../ui/button.js';

const periodPanelQuery = graphql`
  query PeriodPanelQuery($filters: BalanceReportFilters!) {
    balanceReportTransactions(filters: $filters) {
      id
      discussionSummary {
        total
        open
      }
      ...sharedFragments_TransactionForTransactionsTableFields @relay(mask: false)
      ...sharedFragments_TransactionToDownloadForTransactionsTableFields @relay(mask: false)
    }
  }
`;

/** Fetches a period's transactions before it opens (see `prefetchSectionQuery`). */
export function prefetchPeriodPanel(filters: BalanceReportFilters): void {
  void prefetchSectionQuery<PeriodPanelQuery>(periodPanelQuery, { filters });
}

/**
 * The transactions of an open period, the largest first: the ones its figures count, by the same
 * filters. Each links to its charge.
 */
export function PeriodPanel({
  filters,
  label,
}: {
  /** The report's filters, narrowed to the period's dates. */
  filters: BalanceReportFilters;
  label: string;
}): ReactElement {
  const [{ data, fetching, error }, refetch] = useSectionQuery<PeriodPanelQuery>(periodPanelQuery, {
    filters,
  });
  const transactions = data?.balanceReportTransactions;

  // The counter on a row opens that transaction's discussions.
  const [discussionTarget, setDiscussionTarget] = useState<DiscussionTarget | null>(null);
  const closeDiscussions = useCallback((): void => setDiscussionTarget(null), []);
  const onDiscussionChange = useCallback((): void => void refetch(), [refetch]);
  const discussions = useMemo(
    () =>
      itemDiscussionsOf(transactions ?? [], id => setDiscussionTarget({ kind: 'transaction', id })),
    [transactions],
  );
  // Tables made for urql fragments: the same rows, handed over once per answer.
  const rows = useMemo(
    () =>
      asUrqlFragment<Parameters<typeof TransactionsTable>[0]['transactionsProps']>(
        transactions ?? [],
      ),
    [transactions],
  );

  if (!transactions) {
    return fetching || !error ? (
      <div className="flex justify-center py-6">
        <AccounterBarSpinner />
      </div>
    ) : (
      <div className="flex items-center justify-center gap-3 py-6 text-sm">
        {t('Could not load the transactions')}
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          {t('Try again')}
        </Button>
      </div>
    );
  }
  return (
    <section aria-label={t('{period} transactions', { period: label })}>
      <ItemDiscussionsDialog
        target={discussionTarget}
        onClose={closeDiscussions}
        onChange={onDiscussionChange}
      />
      <div className="flex items-center justify-between pb-2">
        <p className="text-sm text-muted-foreground">
          {t('Largest first. Each row links to its charge.')}
        </p>
        <DownloadCSV rawTransactions={asUrqlFragment(transactions)} />
      </div>
      <TransactionsTable transactionsProps={rows} discussions={discussions} enableChargeLink />
    </section>
  );
}
