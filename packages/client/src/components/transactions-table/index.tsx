import { useMemo, useState, type ReactElement } from 'react';
import { flexRender, useTable, type SortingState } from '@tanstack/react-table';
import { EditTransactionModal, Pagination } from '@/components/common/index.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { TransactionForTransactionsTableFieldsFragmentDoc } from '@/gql/graphql.js';
import { getFragmentData, type FragmentType } from '@/gql/index.js';
import type { ChargeType } from '@/helpers/charges.js';
import { paginatedTableFeaturesConfig } from '@/lib/table-features.js';
import { t } from '../../i18n/index.js';
import type { ItemDiscussions } from '../charges/discussions/discussion-counter.js';
import {
  actionsColumn,
  columns,
  discussionsColumn,
  type TransactionsTableRowType,
} from './columns.js';

type Props = {
  transactionsProps: FragmentType<typeof TransactionForTransactionsTableFieldsFragmentDoc>[];
  enableEdit?: boolean;
  enableChargeLink?: boolean;
  /** The charge these transactions belong to, when rendered inside one. */
  chargeType?: ChargeType;
  onChange?: () => void;
  /** Set inside a charge's details: a counter on each row, opening the discussions on it. */
  discussions?: ItemDiscussions;
};

export const TransactionsTable = ({
  transactionsProps,
  onChange,
  enableEdit,
  enableChargeLink,
  chargeType,
  discussions,
}: Props): ReactElement => {
  const [editTransactionId, setEditTransactionId] = useState<string | undefined>(undefined);
  const [sorting, setSorting] = useState<SortingState>([]);

  const transactions = useMemo(() => {
    return transactionsProps.map(rawTransaction => {
      return getFragmentData(TransactionForTransactionsTableFieldsFragmentDoc, rawTransaction);
    });
  }, [transactionsProps]);

  const data: TransactionsTableRowType[] = useMemo(() => {
    return transactions.map(transaction => {
      return {
        ...transaction,
        editTransaction: setEditTransactionId,
        onUpdate: onChange || (() => {}),
        enableEdit,
        enableChargeLink,
        chargeType,
        discussions: discussions && {
          summary: discussions.summaries.get(transaction.id),
          onOpen: (): void => discussions.onOpen(transaction.id),
        },
      };
    });
  }, [transactions, enableEdit, enableChargeLink, chargeType, onChange, discussions]);

  const tableColumns = useMemo(() => {
    return [
      ...columns,
      ...(discussions ? [discussionsColumn] : []),
      ...(enableEdit || enableChargeLink ? [actionsColumn] : []),
    ];
  }, [enableEdit, enableChargeLink, discussions]);

  const table = useTable({
    features: paginatedTableFeaturesConfig,
    data,
    columns: tableColumns,
    onSortingChange: setSorting,
    state: {
      sorting,
    },
    initialState: {
      pagination: {
        pageIndex: 0,
        pageSize: 100,
      },
      sorting: [
        {
          id: 'eventDate',
          desc: true,
        },
      ],
    },
  });

  return (
    <>
      <Table
      //  className="w-full h-full"
      >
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
              <TableCell colSpan={columns.length} className="h-24 text-center">
                {t('No results.')}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {table.getPageCount() > 1 && (
        <div className="flex items-center justify-end space-x-2 py-4">
          <Pagination
            currentPageIndex={table.state.pagination.pageIndex}
            totalPages={table.getPageCount()}
            onChange={page => table.setPageIndex(page)}
          />
        </div>
      )}
      <EditTransactionModal
        transactionID={editTransactionId}
        close={() => setEditTransactionId(undefined)}
        onChange={onChange ?? (() => {})}
      />
    </>
  );
};
