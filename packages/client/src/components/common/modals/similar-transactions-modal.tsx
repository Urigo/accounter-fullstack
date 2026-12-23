'use client';

import React, { useCallback, useEffect, useMemo, type ReactElement } from 'react';
import { format } from 'date-fns';
import { ErrorBoundary } from 'react-error-boundary';
import { useQuery } from 'urql';
import { flexRender, useTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { tableFeaturesConfig, type TableFeaturesConfig } from '@/lib/table-features.js';
import { SimilarTransactionsDocument } from '../../../gql/graphql.js';
import { useUpdateTransactions } from '../../../hooks/use-update-transactions.js';
import { t } from '../../../i18n/index.js';
import { getAccountTypeLabel } from '../../financial-accounts/utils.js';
import { Button } from '../../ui/button.js';
import { Card } from '../../ui/card.js';
import { Checkbox } from '../../ui/checkbox.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { AccounterLoader } from '../index.js';

type Transaction = {
  id: string;
  amountRaw: number;
  amountFormatted: string;
  sourceDescription: string;
  eventDate: Date;
  valueDate?: Date;
  accountType: string;
  accountName: string;
};

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query SimilarTransactions($transactionId: UUID!, $withMissingInfo: Boolean!) {
    similarTransactions(transactionId: $transactionId, withMissingInfo: $withMissingInfo) {
      id
      account {
        id
        name
        type
      }
      amount {
        formatted
        raw
      }
      effectiveDate
      eventDate
      sourceDescription
    }
  }
`;

/** The event date, and the value date below it when it is another day. */
function TransactionDates({ transaction }: { transaction: Transaction }): ReactElement {
  const eventDate = format(transaction.eventDate, 'yyyy-MM-dd');
  const valueDate = transaction.valueDate && format(transaction.valueDate, 'yyyy-MM-dd');
  return (
    <div className="flex flex-col gap-0.5">
      <span>{eventDate}</span>
      {valueDate && valueDate !== eventDate ? (
        <span className="text-xs text-hc-fg-2">
          {t('Value date')} <bdi>{valueDate}</bdi>
        </span>
      ) : null}
    </div>
  );
}

/** Classes for a column's header and cells. */
const columnClassNames: Record<string, { head?: string; cell?: string }> = {
  // A bank description is one long line, often with no spaces to break at.
  sourceDescription: { cell: 'w-full whitespace-normal wrap-anywhere' },
  eventDate: { head: 'max-sm:hidden', cell: 'max-sm:hidden' },
};

const columns: ColumnDef<TableFeaturesConfig, Transaction>[] = [
  {
    id: 'select',
    header: ({ table }) => (
      <Checkbox
        checked={
          table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && 'indeterminate')
        }
        onCheckedChange={value => table.toggleAllPageRowsSelected(!!value)}
        aria-label={t('Select all')}
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={value => row.toggleSelected(!!value)}
        aria-label={t('Select row')}
      />
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: 'sourceDescription',
    header: t('Description'),
    cell: ({ row }) => (
      <div className="flex flex-col gap-0.5">
        <div>
          <bdi>{row.original.sourceDescription}</bdi>
        </div>
        <span className="text-xs text-hc-fg-2">
          {row.original.accountType} · <bdi>{row.original.accountName}</bdi>
        </span>
        {/* A phone has no room for the date column, so the dates go here instead. */}
        <div className="text-xs sm:hidden">
          <TransactionDates transaction={row.original} />
        </div>
      </div>
    ),
  },
  {
    accessorKey: 'eventDate',
    header: t('Date'),
    cell: ({ row }) => <TransactionDates transaction={row.original} />,
  },
  {
    accessorKey: 'amountRaw',
    header: () => <div className="text-end">{t('Amount')}</div>,
    cell: ({ row }) => (
      <div className="text-end">
        <bdi>{row.original.amountFormatted}</bdi>
      </div>
    ),
  },
];

export function SimilarTransactionsModal({
  transactionId,
  counterpartyId,
  open,
  onOpenChange,
  onClose,
}: {
  transactionId: string;
  counterpartyId?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onClose?: () => void;
}) {
  const [{ data, fetching }, fetchSimilarTransactions] = useQuery({
    pause: true,
    query: SimilarTransactionsDocument,
    variables: {
      transactionId,
      withMissingInfo: true,
    },
  });

  useEffect(() => {
    if (open && counterpartyId) {
      fetchSimilarTransactions();
    }
  }, [open, counterpartyId, fetchSimilarTransactions, transactionId]);

  const onDialogChange = useCallback(
    (openState: boolean) => {
      onOpenChange(openState);
      if (open && !openState) {
        onClose?.();
      }
    },
    [onOpenChange, onClose, open],
  );

  const transactions = useMemo(() => {
    const transactions =
      data?.similarTransactions.map(t => ({
        id: t.id,
        amountRaw: t.amount.raw,
        amountFormatted: t.amount.formatted,
        sourceDescription: t.sourceDescription,
        eventDate: new Date(t.eventDate),
        valueDate: t.effectiveDate ? new Date(t.effectiveDate) : undefined,
        accountType: getAccountTypeLabel(t.account.type),
        accountName: t.account.name,
      })) ?? [];
    if (data && transactions.length === 0) {
      onDialogChange(false);
    }
    return transactions;
  }, [data, onDialogChange]);

  return (
    <Dialog
      open={open && !!counterpartyId && transactions.length > 0}
      onOpenChange={onDialogChange}
    >
      <DialogContent className="flex max-h-[calc(100vh-2rem)] flex-col sm:max-w-3xl">
        <ErrorBoundary fallback={<div>{t('Error fetching similar transactions')}</div>}>
          {fetching ? (
            <AccounterLoader />
          ) : counterpartyId ? (
            <SimilarTransactionsTable
              data={transactions}
              counterpartyId={counterpartyId}
              onOpenChange={onDialogChange}
            />
          ) : null}
        </ErrorBoundary>
      </DialogContent>
    </Dialog>
  );
}

function SimilarTransactionsTable({
  data,
  counterpartyId,
  onOpenChange,
}: {
  data: Transaction[];
  counterpartyId: string;
  onOpenChange: (open: boolean) => void;
}) {
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [rowSelection, setRowSelection] = React.useState({});

  const table = useTable({
    features: tableFeaturesConfig,
    data,
    columns,
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    state: {
      sorting,
      rowSelection,
    },
  });

  const selectedCount = table.getSelectedRowModel().rows.length;

  const { updateTransactions } = useUpdateTransactions();

  const onApproveSelected = useCallback(async () => {
    const ids = table.getSelectedRowModel().rows.map(row => row.original.id);

    // Avoid overloading the server with Promise.all
    await updateTransactions({
      transactionIds: ids,
      fields: {
        counterpartyId,
      },
    });

    onOpenChange(false);
  }, [updateTransactions, onOpenChange, table, counterpartyId]);

  useEffect(() => {
    if (data.length === 0) {
      onOpenChange(false);
    }
  }, [data.length, onOpenChange]);

  if (!data.length) {
    return null;
  }

  return (
    <>
      <DialogHeader className="pe-8">
        <DialogTitle>{t('Similar transactions')}</DialogTitle>
        <DialogDescription>
          {t('Select the transactions that should get the same counterparty.')}
        </DialogDescription>
      </DialogHeader>
      {/* The only part that scrolls, so the title and the approve button stay in view. */}
      <Card className="min-h-0 overflow-y-auto">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map(headerGroup => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map(header => {
                  return (
                    <TableHead key={header.id} className={columnClassNames[header.column.id]?.head}>
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map(row => (
              <TableRow key={row.id} data-state={row.getIsSelected() && 'selected'}>
                {row.getVisibleCells().map(cell => (
                  <TableCell key={cell.id} className={columnClassNames[cell.column.id]?.cell}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <DialogFooter className="sm:items-center sm:justify-between">
        <span className="text-sm text-hc-fg-2">
          {t('{selected} of {total} selected', { selected: selectedCount, total: data.length })}
        </span>
        <Button onClick={onApproveSelected} disabled={selectedCount === 0}>
          {t('Approve selected')}
        </Button>
      </DialogFooter>
    </>
  );
}
