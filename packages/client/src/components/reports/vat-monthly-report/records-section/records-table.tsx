import { useMemo, useState, type ReactElement } from 'react';
import {
  BarChart3,
  ChevronDownIcon,
  ChevronUpIcon,
  FileText,
  PanelTopClose,
  PanelTopOpen,
} from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import {
  flexRender,
  useTable,
  type ColumnVisibilityState,
  type SortingState,
} from '@tanstack/react-table';
import { Card } from '@/components/ui/card.js';
import { tableFeaturesConfig } from '@/lib/table-features.js';
import type { RecordsTable_records$key } from '../../../../relay/__generated__/RecordsTable_records.graphql.js';
import { Button } from '../../../ui/button.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { useOpenChargePanel } from '../charge-side-panel.js';
import { SectionSummary } from '../section-summary.js';
import { matchesVatReportRowFilter, type VatReportRowFilter } from '../utils.js';
import { recordColumns, type RecordsTableRowType, type VatReportSide } from './record-columns.js';

/**
 * The records of one side of the report, income or expenses: one row per document. The two sides
 * read the same fields and differ only in their columns.
 */
const recordsTableFragment = graphql`
  fragment RecordsTable_records on VatReportRecord @relay(plural: true) {
    id
    ...AccountantApproval_record
    business {
      __typename
      id
      name
    }
    charge {
      id
      accountantApproval
      userDescription
    }
    vatNumber
    image
    allocationNumber
    documentSerial
    documentDate
    chargeDate
    document {
      id
    }
    amount {
      formatted
      raw
    }
    localAmount {
      formatted
      raw
    }
    localVat {
      formatted
      raw
    }
    foreignVatAfterDeduction {
      formatted
      raw
    }
    localVatAfterDeduction {
      formatted
      raw
    }
    roundedLocalVatAfterDeduction {
      formatted
      raw
    }
    taxReducedLocalAmount {
      formatted
      raw
    }
    taxReducedForeignAmount {
      formatted
      raw
    }
    recordType
  }
`;

interface Props {
  side: VatReportSide;
  records: RecordsTable_records$key;
  toggleMergeCharge: (chargeId: string) => void;
  mergeSelectedCharges: Set<string>;
  /** The screen's search and approval filter. */
  rowFilter: VatReportRowFilter;
}

export const RecordsTable = ({
  side,
  records: recordsKey,
  toggleMergeCharge,
  mergeSelectedCharges,
  rowFilter,
}: Props): ReactElement => {
  const records = useFragment(recordsTableFragment, recordsKey);
  const openCharge = useOpenChargePanel();
  const columns = recordColumns[side];
  const [isOpened, setIsOpened] = useState(true);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [view, setView] = useState<'detailed' | 'summarized'>('detailed');

  const tableData: RecordsTableRowType[] = useMemo(() => {
    let cumulativeAmount = 0;
    let cumulativeVat = 0;
    const rows: RecordsTableRowType[] = [];

    for (const item of records) {
      if (
        !matchesVatReportRowFilter(rowFilter, item.charge.accountantApproval, [
          item.business?.name,
          item.documentSerial,
          item.vatNumber,
          item.charge.userDescription,
        ])
      ) {
        continue;
      }
      cumulativeAmount += item.taxReducedLocalAmount?.raw ?? 0;
      cumulativeVat += item.roundedLocalVatAfterDeduction?.raw ?? 0;
      rows.push({
        data: item,
        toggleMergeCharge,
        mergeSelectedCharges,
        openCharge,
        cumulativeVat,
        cumulativeAmount,
      });
    }

    return rows;
  }, [records, toggleMergeCharge, mergeSelectedCharges, openCharge, rowFilter]);

  const table = useTable({
    features: tableFeaturesConfig,
    data: tableData,
    columns,
    getRowId: row => row.data.id,
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    state: {
      sorting,
      columnVisibility,
    },
  });

  return (
    <Card className="p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="size-7.5"
            onClick={(): void => setIsOpened(i => !i)}
          >
            {isOpened ? <PanelTopClose className="size-5" /> : <PanelTopOpen className="size-5" />}
          </Button>
          {side === 'income' ? 'Income' : 'Expenses'}
        </h2>
        {isOpened && (
          <div className="flex gap-2">
            <Button
              variant={view === 'detailed' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setView('detailed')}
            >
              <FileText className="h-4 w-4 mr-2" />
              Detailed
            </Button>
            <Button
              variant={view === 'summarized' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setView('summarized')}
            >
              <BarChart3 className="h-4 w-4 mr-2" />
              Summarized
            </Button>
          </div>
        )}
      </div>
      {isOpened &&
        (view === 'detailed' ? (
          <Table className="text-xs">
            <TableHeader>
              {table.getHeaderGroups().map(headerGroup => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map(header => (
                    <TableHead
                      key={header.id}
                      colSpan={header.colSpan}
                      className="h-auto px-1 py-2 whitespace-normal"
                    >
                      {header.isPlaceholder ? null : (
                        <Button
                          variant="ghost"
                          onClick={header.column.getToggleSortingHandler()}
                          className="h-auto p-0 text-xs whitespace-normal text-left hover:bg-transparent"
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {{
                            asc: <ChevronUpIcon className="size-5" />,
                            desc: <ChevronDownIcon className="size-5" />,
                          }[header.column.getIsSorted() as string] ?? null}
                        </Button>
                      )}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows?.length ? (
                table.getRowModel().rows.map(row => (
                  <TableRow key={row.id} data-state={row.getIsSelected() && 'selected'}>
                    {row.getVisibleCells().map(cell => (
                      <TableCell key={cell.id} className="px-1 whitespace-normal">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={columns.length} className="h-24 text-center">
                    No results.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        ) : (
          <SectionSummary records={records} />
        ))}
    </Card>
  );
};
