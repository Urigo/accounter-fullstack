import { Fragment, useMemo, useState, type ReactElement } from 'react';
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
  type ExpandedState,
  type SortingState,
} from '@tanstack/react-table';
import { Card } from '@/components/ui/card.js';
import { tableFeaturesConfig } from '@/lib/table-features.js';
import type { IncomeTable_report$key } from '../../../../relay/__generated__/IncomeTable_report.graphql.js';
import { useRefreshCharge } from '../../../../relay/all-charges/charges-list.js';
import { RowExpansion } from '../../../../relay/all-charges/row-expansion.js';
import { Button } from '../../../ui/button.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { SectionSummary } from '../section-summary.js';
import { matchesVatReportRowFilter, type VatReportRowFilter } from '../utils.js';
import { columns, type IncomeTableRowType } from './columns.js';

const incomeTableFragment = graphql`
  fragment IncomeTable_report on VatReportResult {
    income {
      id
      ...AccountantApproval_record
      chargeId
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
      taxReducedForeignAmount {
        formatted
        raw
      }
      taxReducedLocalAmount {
        formatted
        raw
      }
      recordType
    }
  }
`;

interface Props {
  data: IncomeTable_report$key;
  /** A charge of the table was deleted: the report reads it again. */
  onReportChanged: () => void;
  toggleMergeCharge: (chargeId: string) => void;
  mergeSelectedCharges: Set<string>;
  /** The screen's search and approval filter. */
  rowFilter: VatReportRowFilter;
}

export const IncomeTable = ({
  data,
  toggleMergeCharge,
  mergeSelectedCharges,
  onReportChanged,
  rowFilter,
}: Props): ReactElement => {
  const { income } = useFragment(incomeTableFragment, data);
  const refreshCharge = useRefreshCharge();
  const [isOpened, setIsOpened] = useState(true);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const [incomeView, setIncomeView] = useState<'detailed' | 'summarized'>('detailed');

  const tableData: IncomeTableRowType[] = useMemo(() => {
    let incomeCumulativeAmount = 0;
    const rows: IncomeTableRowType[] = [];

    for (const item of income) {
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
      incomeCumulativeAmount += item.taxReducedLocalAmount?.raw ?? 0;
      rows.push({
        data: item,
        toggleMergeCharge,
        mergeSelectedCharges,
        cumulativeAmount: incomeCumulativeAmount,
      });
    }

    return rows;
  }, [income, toggleMergeCharge, mergeSelectedCharges, rowFilter]);

  const table = useTable({
    features: tableFeaturesConfig,
    data: tableData,
    columns,
    getRowId: row => row.data.id,
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onExpandedChange: setExpanded,
    // Detail-panel expansion, not sub-rows: v9 refuses to expand a row whose default
    // `getRowCanExpand` (`!!row.subRows.length`) is false.
    getRowCanExpand: () => true,
    state: {
      sorting,
      columnVisibility,
      expanded,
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
          Income
        </h2>
        {isOpened && (
          <div className="flex gap-2">
            <Button
              variant={incomeView === 'detailed' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setIncomeView('detailed')}
            >
              <FileText className="h-4 w-4 mr-2" />
              Detailed
            </Button>
            <Button
              variant={incomeView === 'summarized' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setIncomeView('summarized')}
            >
              <BarChart3 className="h-4 w-4 mr-2" />
              Summarized
            </Button>
          </div>
        )}
      </div>
      {isOpened &&
        (incomeView === 'detailed' ? (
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
                table.getRowModel().rows.map(row => {
                  const income = row.original.data;
                  return (
                    <Fragment key={row.id}>
                      <TableRow data-state={row.getIsSelected() && 'selected'}>
                        {row.getVisibleCells().map(cell => (
                          <TableCell key={cell.id} className="px-1 whitespace-normal">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        ))}
                      </TableRow>
                      {row.getIsExpanded() && (
                        <TableRow>
                          <TableCell colSpan={columns.length}>
                            <Card className="w-full shadow-lg">
                              <RowExpansion
                                chargeId={income.chargeId}
                                expandAll={false}
                                batchDetails={undefined}
                                onChange={() => refreshCharge(income.chargeId, true)}
                                onChargeDeleted={onReportChanged}
                              />
                            </Card>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })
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
          <SectionSummary records={income} />
        ))}
    </Card>
  );
};
