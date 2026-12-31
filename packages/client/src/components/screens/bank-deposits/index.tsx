import { Fragment, useCallback, useMemo, useState, type ReactElement } from 'react';
import { ChevronDown, ChevronRight, Pencil, Plus } from 'lucide-react';
import { useQuery } from 'urql';
import { flexRender, useTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { DepositDialog } from '@/components/bank-deposits/deposit-dialog.js';
import { DepositsTransactionsTable } from '@/components/bank-deposits/index.js';
import {
  ItemDiscussionsDialog,
  type DiscussionTarget,
} from '@/components/charges/discussions/item-discussions-dialog.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip.js';
import { AllDepositsDocument } from '@/gql/graphql.js';
import { useStableValue } from '@/hooks/use-stable-value.js';
import { tableFeaturesConfig, type TableFeaturesConfig } from '@/lib/table-features.js';
import { t } from '../../../i18n/index.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AllDeposits {
    allDeposits {
      id
      name
      currency
      openDate
      closeDate
      isOpen
      metadata {
        id
        currentBalance {
          raw
          formatted
        }
        totalDeposit {
          raw
          formatted
        }
        totalInterest {
          raw
          formatted
        }
        # transactions field exists but we don't need to pull ids here
      }
    }
  }
`;

type DepositRow = {
  id: string;
  name: string;
  currency: string | null;
  openDate: string | null;
  closeDate: string | null;
  isOpen: boolean;
  currentBalanceRaw: number;
  currentBalanceFormatted: string;
  totalDepositRaw: number;
  totalDepositFormatted: string;
  totalInterestRaw: number;
  totalInterestFormatted: string;
};

export function DepositsScreen(): ReactElement {
  const [{ data, fetching }, refetch] = useQuery({ query: AllDepositsDocument });
  const [sorting, setSorting] = useState<SortingState>([{ id: 'openDate', desc: false }]);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingDeposit, setEditingDeposit] = useState<DepositRow | null>(null);
  const [reassignToken, setReassignToken] = useState(0);

  // A reassign changes both deposits' balances (this list) and moves a
  // transaction between two deposit tables. Refetch the list and bump the token
  // so every mounted transaction table re-executes its own query.
  const handleTransactionReassigned = useCallback(() => {
    setReassignToken(token => token + 1);
    refetch({ requestPolicy: 'network-only' });
  }, [refetch]);

  // The counter on a transaction row opens that transaction's discussions. A change moves no
  // balance: bumping the token reads every mounted table again, and no more.
  const [discussionTarget, setDiscussionTarget] = useState<DiscussionTarget | null>(null);
  const openTransactionDiscussions = useCallback(
    (transactionId: string): void =>
      setDiscussionTarget({ kind: 'transaction', id: transactionId }),
    [],
  );
  const closeDiscussions = useCallback((): void => setDiscussionTarget(null), []);
  const handleDiscussionChange = useCallback((): void => setReassignToken(token => token + 1), []);

  const computedRows: DepositRow[] = useMemo(() => {
    const deposits = data?.allDeposits ?? [];
    return deposits.map(d => ({
      id: d.id,
      name: d.name,
      currency: d.currency ?? null,
      openDate: d.openDate ?? null,
      closeDate: d.closeDate ?? null,
      isOpen: d.isOpen,
      currentBalanceRaw: d.metadata.currentBalance?.raw ?? 0,
      currentBalanceFormatted: d.metadata.currentBalance?.formatted ?? '',
      totalDepositRaw: d.metadata.totalDeposit?.raw ?? 0,
      totalDepositFormatted: d.metadata.totalDeposit?.formatted ?? '',
      totalInterestRaw: d.metadata.totalInterest?.raw ?? 0,
      totalInterestFormatted: d.metadata.totalInterest?.formatted ?? '',
    }));
  }, [data]);

  // Keep a stable reference across refetches so the table (and its expanded
  // sub-rows) only re-render when the deposits actually changed.
  const rows = useStableValue(computedRows);

  const columns = useMemo<ColumnDef<TableFeaturesConfig, DepositRow>[]>(
    () => [
      {
        id: 'expander',
        header: () => null,
        cell: ({ row }) => (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => row.toggleExpanded()}
            aria-label={row.getIsExpanded() ? t('Collapse') : t('Expand')}
          >
            {row.getIsExpanded() ? <ChevronDown /> : <ChevronRight className="rtl:rotate-180" />}
          </Button>
        ),
        enableSorting: false,
      },
      {
        accessorKey: 'name',
        header: t('Deposit Name'),
        cell: info => <span className="font-mono text-xs">{info.getValue<string>()}</span>,
      },
      {
        accessorKey: 'currency',
        header: t('Currency'),
      },
      {
        accessorKey: 'isOpen',
        header: t('Status'),
        cell: info =>
          info.getValue<boolean>() ? (
            <Badge className="bg-green-600 text-white" variant="secondary">
              {t('Open')}
            </Badge>
          ) : (
            <Badge variant="secondary">{t('Closed')}</Badge>
          ),
        sortFn: (a, b) => Number(a.original.isOpen) - Number(b.original.isOpen),
      },
      {
        accessorKey: 'openDate',
        header: t('Open Date'),
        cell: info => <span>{info.getValue<string>()}</span>,
      },
      {
        accessorKey: 'closeDate',
        header: t('Close Date'),
        cell: info => <span>{info.getValue<string | null>() ?? '-'}</span>,
        sortFn: (a, b) => {
          const av = a.original.closeDate ?? '';
          const bv = b.original.closeDate ?? '';
          return av.localeCompare(bv);
        },
      },
      {
        id: 'totalDeposit',
        header: t('Total Deposit'),
        accessorFn: row => row.totalDepositRaw,
        cell: info => (
          <span className="tabular-nums">
            <bdi dir="ltr">{info.row.original.totalDepositFormatted}</bdi>
          </span>
        ),
        sortFn: (a, b) => a.original.totalDepositRaw - b.original.totalDepositRaw,
      },
      {
        id: 'currentBalance',
        header: t('Current Balance'),
        accessorFn: row => row.currentBalanceRaw,
        cell: info => (
          <span className="tabular-nums">
            <bdi dir="ltr">{info.row.original.currentBalanceFormatted}</bdi>
          </span>
        ),
        sortFn: (a, b) => a.original.currentBalanceRaw - b.original.currentBalanceRaw,
      },
      {
        id: 'totalInterest',
        header: t('Total Interest'),
        accessorFn: row => row.totalInterestRaw,
        cell: info => (
          <span className="tabular-nums">
            <bdi dir="ltr">{info.row.original.totalInterestFormatted}</bdi>
          </span>
        ),
        sortFn: (a, b) => a.original.totalInterestRaw - b.original.totalInterestRaw,
      },
      {
        id: 'actions',
        header: () => null,
        cell: ({ row }) => (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={e => {
                  e.stopPropagation();
                  setEditingDeposit(row.original);
                }}
                aria-label={t('Edit deposit')}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('Edit deposit')}</TooltipContent>
          </Tooltip>
        ),
        enableSorting: false,
      },
    ],
    [setEditingDeposit],
  );

  const table = useTable({
    features: tableFeaturesConfig,
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getRowCanExpand: () => true,
  });

  return (
    <div className="max-w-[95vw]">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t('Bank Deposits')}</h1>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="me-2 h-4 w-4" />
          {t('New Deposit')}
        </Button>
      </div>

      <div className="mt-6 overflow-hidden rounded-md border">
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
            {fetching && !data ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  {t('Loading…')}
                </TableCell>
              </TableRow>
            ) : table.getRowModel().rows?.length ? (
              table.getRowModel().rows.map(row => (
                <Fragment key={row.id}>
                  <TableRow data-state={row.getIsSelected() && 'selected'}>
                    {row.getVisibleCells().map(cell => (
                      <TableCell key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                  {row.getIsExpanded() ? (
                    <TableRow>
                      <TableCell colSpan={columns.length}>
                        <DepositsTransactionsTable
                          depositId={row.original.id}
                          enableReassign
                          enableChargeLink
                          refetch={handleTransactionReassigned}
                          reassignToken={reassignToken}
                          onOpenDiscussions={openTransactionDiscussions}
                        />
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  {t('No results.')}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <DepositDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onSuccess={() => refetch({ requestPolicy: 'network-only' })}
      />

      <DepositDialog
        open={!!editingDeposit}
        onOpenChange={open => {
          if (!open) setEditingDeposit(null);
        }}
        deposit={editingDeposit ?? undefined}
        onSuccess={() => refetch({ requestPolicy: 'network-only' })}
      />

      <ItemDiscussionsDialog
        target={discussionTarget}
        onClose={closeDiscussions}
        onChange={handleDiscussionChange}
      />
    </div>
  );
}
