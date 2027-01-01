import { useContext, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ExternalLink } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import { flexRender, useTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { useStableValue } from '@/hooks/use-stable-value.js';
import { tableFeaturesConfig, type TableFeaturesConfig } from '@/lib/table-features.js';
import { UserContext } from '@/providers/user-context.js';
import { ROUTES } from '@/router/routes.js';
import { Currency } from '../../gql/graphql.js';
import { ltr, t } from '../../i18n/index.js';
import { serverText } from '../../i18n/server-text.js';
import type { DepositsTransactionsTableQuery } from '../../relay/__generated__/DepositsTransactionsTableQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import {
  DiscussionCounter,
  itemDiscussionsOf,
  type ItemDiscussions,
} from '../charges/discussions/discussion-counter.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { Button } from '../ui/button.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.js';
import { columns, type DepositTransactionRowType } from './columns.js';
import { DepositReassignDialog } from './deposit-reassign-dialog.js';
import { buildDepositTableRows } from './utils.js';

const depositsTransactionsTableQuery = graphql`
  query DepositsTransactionsTableQuery($depositId: UUID!) {
    deposit(id: $depositId) {
      id
      currency
      metadata {
        id
        transactions {
          id
          discussionSummary {
            total
            open
          }
          eventDate
          chargeId
          amount {
            raw
            formatted
            currency
          }
          debitExchangeRates {
            aud
            cad
            eur
            gbp
            jpy
            sek
            usd
            date
          }
          eventExchangeRates {
            aud
            cad
            eur
            gbp
            jpy
            sek
            usd
            date
          }
        }
        interestTransactionIds
      }
      timeline {
        id
        steps {
          id
          chargeId
          transactionIds
          date
          rate
          revaluation {
            raw
          }
          capitalizedInterest {
            raw
          }
          capitalizedInterestLocal {
            raw
          }
          taxCapitalized {
            raw
          }
          taxPaidOut {
            raw
          }
          source
          warnings
        }
        yearEnds {
          id
          date
          revaluation {
            raw
          }
        }
        unmatchedTaxEvents {
          id
          date
          actionTypeDescription
          taxableAmount {
            formatted
          }
        }
        warnings
      }
    }
  }
`;

type Props = {
  depositId: string;
  enableReassign?: boolean;
  /** Adds a per-row button that opens the row's charge in a new tab. */
  enableChargeLink?: boolean;
  refetch?: () => void;
  /**
   * Bumped by the parent whenever any transaction is reassigned. A
   * mutation does not read this list again on its own; each mounted table re-executes its own transactions query when
   * this token changes so both the source and the target deposit refresh.
   */
  reassignToken?: number;
  /**
   * Adds a discussions counter on each transaction row, and what pressing it does. Left out where
   * the table is shown inside a charge's details, which has its own Discussions section.
   */
  onOpenDiscussions?: (transactionId: string) => void;
};

export function DepositsTransactionsTable({
  depositId,
  enableReassign = false,
  enableChargeLink = false,
  refetch,
  reassignToken,
  onOpenDiscussions,
}: Props): ReactElement {
  const { userContext } = useContext(UserContext);
  const [sorting, setSorting] = useState<SortingState>([{ id: 'date', desc: false }]);

  const [{ data, fetching }, reexecuteQuery] = useSectionQuery<DepositsTransactionsTableQuery>(
    depositsTransactionsTableQuery,
    { depositId },
  );

  // Re-execute this deposit's transactions query when a reassign happens
  // elsewhere. Skip the initial render — the query already fetches on mount.
  const previousReassignToken = useRef(reassignToken);
  useEffect(() => {
    if (previousReassignToken.current === reassignToken) {
      return;
    }
    previousReassignToken.current = reassignToken;
    void reexecuteQuery();
  }, [reassignToken, reexecuteQuery]);

  // Empty while the user works in several businesses at once: there is no one local currency then.
  const localCurrency = (userContext?.context.defaultLocalCurrency || Currency.Ils) as Currency;

  const computedTableData: DepositTransactionRowType[] = useMemo(() => {
    if (!data?.deposit?.metadata.transactions) {
      return [];
    }
    return buildDepositTableRows({
      transactions: data.deposit.metadata.transactions,
      interestTransactionIds: data.deposit.metadata.interestTransactionIds,
      timeline: data.deposit.timeline ?? null,
      depositCurrency: data.deposit.currency ?? null,
      localCurrency,
    });
  }, [data, localCurrency]);

  // Keep a stable reference across refetches so the table only re-renders when
  // the transactions actually changed, avoiding a "blink" on background refetch.
  const tableData = useStableValue(computedTableData);

  // The counts come with the transactions, next to the rows: the realized rows (interest, tax,
  // revaluation) are not transactions and have none.
  const discussions: ItemDiscussions | undefined = useMemo(
    () =>
      onOpenDiscussions && data?.deposit
        ? itemDiscussionsOf(data.deposit.metadata.transactions, onOpenDiscussions)
        : undefined,
    [data, onOpenDiscussions],
  );

  const columnsWithActions: ColumnDef<TableFeaturesConfig, DepositTransactionRowType>[] =
    useMemo(() => {
      const originEqualsLocal =
        !!data?.deposit?.currency && data.deposit.currency === localCurrency;

      const baseColumns: ColumnDef<TableFeaturesConfig, DepositTransactionRowType>[] =
        originEqualsLocal
          ? columns.filter(c => c.id !== 'amount' && c.id !== 'cumulativeBalance')
          : columns;

      const actionColumns: ColumnDef<TableFeaturesConfig, DepositTransactionRowType>[] =
        enableReassign || enableChargeLink
          ? [
              {
                id: 'actions',
                header: t('Actions'),
                cell: ({ row }) => (
                  <div className="flex items-center gap-1">
                    {enableChargeLink && row.original.chargeId ? (
                      <Button variant="ghost" size="sm" asChild>
                        <Link
                          to={ROUTES.CHARGES.DETAIL(row.original.chargeId)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {t('Charge')}
                          <ExternalLink className="ms-1 size-3" />
                        </Link>
                      </Button>
                    ) : null}
                    {enableReassign && row.original.kind === 'transaction' ? (
                      <DepositReassignDialog
                        depositId={depositId}
                        chargeId={row.original.chargeId}
                        refetch={refetch}
                      />
                    ) : null}
                  </div>
                ),
              },
            ]
          : [];

      const discussionColumns: ColumnDef<TableFeaturesConfig, DepositTransactionRowType>[] =
        discussions
          ? [
              {
                id: 'discussions',
                header: () => <span className="sr-only">{t('Discussions')}</span>,
                enableSorting: false,
                cell: ({ row }) =>
                  row.original.kind === 'transaction' ? (
                    <DiscussionCounter
                      summary={discussions.summaries.get(row.original.id)}
                      onOpen={() => discussions.onOpen(row.original.id)}
                    />
                  ) : null,
              },
            ]
          : [];

      return [...baseColumns, ...discussionColumns, ...actionColumns];
    }, [discussions, enableReassign, enableChargeLink, depositId, refetch, data, localCurrency]);

  const table = useTable({
    features: tableFeaturesConfig,
    data: tableData,
    columns: columnsWithActions,
    onSortingChange: setSorting,
    state: { sorting },
  });

  if (fetching && !data) {
    return (
      <div className="flex h-64 w-full items-center justify-center">
        <AccounterBarSpinner />
      </div>
    );
  }

  const timeline = data?.deposit?.timeline;
  // the deposit loaded but its timeline couldn't be built: the table shows the transactions only
  const timelineMissing = !!data?.deposit && !timeline;
  // the server repeats some deposit-level warnings on a step (the ledger reads step warnings only)
  const timelineWarnings = [
    ...new Set([
      ...(timeline?.warnings ?? []),
      ...(timeline?.steps.flatMap(step => step.warnings) ?? []),
    ]),
  ];
  const unmatchedTaxEvents = timeline?.unmatchedTaxEvents ?? [];

  return (
    <>
      {(timelineMissing || timelineWarnings.length > 0 || unmatchedTaxEvents.length > 0) && (
        <div className="mb-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-800">
          {timelineMissing && (
            <div>
              {t(
                "The deposit timeline couldn't be built, so capitalized interest, tax and revaluations are not shown and the balances cover the transactions only.",
              )}
            </div>
          )}
          {timelineWarnings.map(warning => (
            <div key={warning}>{serverText(warning)}</div>
          ))}
          {unmatchedTaxEvents.length > 0 && (
            <div>
              {t(
                '{count} bank tax event(s) of this account match no deposit event (is a deposit charge unassigned?):',
                { count: unmatchedTaxEvents.length },
              )}{' '}
              {unmatchedTaxEvents
                .map(e => `${e.date} ${e.actionTypeDescription} ${ltr(e.taxableAmount.formatted)}`)
                .join(', ')}
            </div>
          )}
        </div>
      )}
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map(headerGroup => (
            <TableRow key={headerGroup.id}>
              {headerGroup.headers.map(header => (
                <TableHead key={header.id} colSpan={header.colSpan}>
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows?.length ? (
            table.getRowModel().rows.map(row => (
              <TableRow key={row.id}>
                {row.getVisibleCells().map(cell => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={columnsWithActions.length} className="h-24 text-center">
                {t('No transactions in this deposit.')}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </>
  );
}
