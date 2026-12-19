import { useMemo, useState, type ReactElement } from 'react';
import { flexRender, useTable, type SortingState } from '@tanstack/react-table';
import { Pagination } from '@/components/common/index.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import {
  LedgerRecordsTableFieldsFragmentDoc,
  ProposedLedgerRecordFieldsFragmentDoc,
  type LedgerRecordsTableFieldsFragment,
} from '@/gql/graphql.js';
import { getFragmentData, type FragmentType } from '@/gql/index.js';
import { EMPTY_UUID } from '@/helpers/consts.js';
import { paginatedTableFeaturesConfig } from '@/lib/table-features.js';
import { t } from '../../i18n/index.js';
import { columns } from './columns.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment LedgerRecordsTableFields on LedgerRecord {
    id
    creditAccount1 {
      __typename
      id
      name
    }
    creditAccount2 {
      __typename
      id
      name
    }
    debitAccount1 {
      __typename
      id
      name
    }
    debitAccount2 {
      __typename
      id
      name
    }
    creditAmount1 {
      formatted
      currency
    }
    creditAmount2 {
      formatted
      currency
    }
    debitAmount1 {
      formatted
      currency
    }
    debitAmount2 {
      formatted
      currency
    }
    localCurrencyCreditAmount1 {
      formatted
      raw
    }
    localCurrencyCreditAmount2 {
      formatted
      raw
    }
    localCurrencyDebitAmount1 {
      formatted
      raw
    }
    localCurrencyDebitAmount2 {
      formatted
      raw
    }
    invoiceDate
    valueDate
    description
    reference
  }
`;

// What generating the ledger again would write: the same fields, for a record that is not stored
// and so has no id. `replacesRecordId` names the stored record it would take the place of.
// `ledger-table.test.ts` keeps the two field lists the same.
// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ProposedLedgerRecordFields on ProposedLedgerRecord {
    replacesRecordId
    creditAccount1 {
      __typename
      id
      name
    }
    creditAccount2 {
      __typename
      id
      name
    }
    debitAccount1 {
      __typename
      id
      name
    }
    debitAccount2 {
      __typename
      id
      name
    }
    creditAmount1 {
      formatted
      currency
    }
    creditAmount2 {
      formatted
      currency
    }
    debitAmount1 {
      formatted
      currency
    }
    debitAmount2 {
      formatted
      currency
    }
    localCurrencyCreditAmount1 {
      formatted
      raw
    }
    localCurrencyCreditAmount2 {
      formatted
      raw
    }
    localCurrencyDebitAmount1 {
      formatted
      raw
    }
    localCurrencyDebitAmount2 {
      formatted
      raw
    }
    invoiceDate
    valueDate
    description
    reference
  }
`;

function getRowColorByStatus(status?: 'New' | 'Diff' | 'Deleted'): string {
  let rowStyle = '';
  switch (status) {
    case 'New':
      rowStyle = 'bg-green-100/30';
      break;
    case 'Deleted':
      rowStyle = 'bg-red-100/30';
      break;
    case 'Diff':
      rowStyle = 'bg-yellow-100/30';
      break;
  }
  return rowStyle;
}

/** What a ledger record shows, whether it is stored or only proposed. */
export type LedgerRecordValues = Omit<
  LedgerRecordsTableFieldsFragment,
  'id' | '__typename' | ' $fragmentName'
>;

export type LedgerRecordRow = LedgerRecordsTableFieldsFragment & {
  matchingStatus?: 'New' | 'Diff' | 'Deleted';
  /** What generating the ledger again would write in this record's place. */
  diff?: LedgerRecordValues;
};

type Props = {
  ledgerRecordsData: FragmentType<typeof LedgerRecordsTableFieldsFragmentDoc>[];
  /** What generating the ledger again would change (`LedgerValidation.proposedRecords`). */
  ledgerDiffData?: FragmentType<typeof ProposedLedgerRecordFieldsFragmentDoc>[];
  matches?: string[];
};

export const LedgerTable = ({
  ledgerRecordsData,
  ledgerDiffData,
  matches,
}: Props): ReactElement => {
  const [sorting, setSorting] = useState<SortingState>([]);

  const data = useMemo(() => {
    const records = ledgerRecordsData.map(recordData =>
      getFragmentData(LedgerRecordsTableFieldsFragmentDoc, recordData),
    );
    const proposals = ledgerDiffData?.map(recordData =>
      getFragmentData(ProposedLedgerRecordFieldsFragmentDoc, recordData),
    );

    const currentRecords: LedgerRecordRow[] = records.map(record => {
      const diff = proposals?.find(proposal => proposal.replacesRecordId === record.id);
      return {
        ...record,
        matchingStatus:
          !matches || matches?.includes(record.id) ? undefined : diff ? 'Diff' : 'Deleted',
        diff,
      };
    });
    // A proposal that replaces nothing is a record that would be added. It has no id; the rows
    // of this table are not looked up by one.
    const newRecords: LedgerRecordRow[] =
      proposals
        ?.filter(proposal => proposal.replacesRecordId == null)
        .map(({ replacesRecordId: _replaces, ' $fragmentName': _fragment, ...values }) => ({
          ...values,
          id: EMPTY_UUID,
          matchingStatus: 'New',
        })) ?? [];
    currentRecords.push(...newRecords);
    return currentRecords;
  }, [ledgerRecordsData, ledgerDiffData, matches]);

  const table = useTable({
    features: paginatedTableFeaturesConfig,
    data,
    columns,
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
          id: 'invoiceDate',
          desc: true,
        },
      ],
    },
  });

  return (
    <>
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map(headerGroup => (
            <TableRow key={headerGroup.id}>
              {headerGroup.headers.map(header => (
                <TableHead className="text-center" key={header.id} colSpan={header.colSpan}>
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
              <TableRow
                key={row.id}
                data-state={row.getIsSelected() && 'selected'}
                className={getRowColorByStatus(row.original.matchingStatus)}
              >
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
      <div className="flex items-center justify-end space-x-2 py-4">
        <Pagination
          currentPageIndex={table.state.pagination.pageIndex}
          totalPages={table.getPageCount()}
          onChange={page => table.setPageIndex(page)}
        />
      </div>
    </>
  );
};
