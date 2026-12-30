import { Fragment, useMemo, useState, type ReactElement } from 'react';
import { ChevronDownIcon, ChevronUpIcon, PanelTopClose, PanelTopOpen } from 'lucide-react';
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
import { t } from '../../../../i18n/index.js';
import type { RecordsTable_records$key } from '../../../../relay/__generated__/RecordsTable_records.graphql.js';
import { useRefreshCharge } from '../../../../relay/all-charges/charges-list.js';
import { RowExpansion } from '../../../../relay/all-charges/row-expansion.js';
import { isRowToggleClick } from '../../../charges/row-toggle-click.js';
import { Button } from '../../../ui/button.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { matchesVatReportRowFilter, type VatReportRowFilter } from '../utils.js';
import { recordColumns, type RecordsTableRowType, type VatReportSide } from './record-columns.js';

/**
 * The records of one side of the report, income or expenses: one row per document. The two sides
 * read the same fields and differ only in their columns.
 */
const recordsTableFragment = graphql`
  fragment RecordsTable_records on VatReportRecord @relay(plural: true) {
    id
    business {
      __typename
      id
      name
    }
    charge {
      __typename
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
      image
      ... on FinancialDocument {
        validation {
          allocationValidation {
            isValid
            message
          }
        }
      }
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
    foreignVat {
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
  /** A charge was deleted from a row: the report reads its lists again. */
  onReportChanged: () => void;
}

export const RecordsTable = ({
  side,
  records: recordsKey,
  toggleMergeCharge,
  mergeSelectedCharges,
  rowFilter,
  onReportChanged,
}: Props): ReactElement => {
  const records = useFragment(recordsTableFragment, recordsKey);
  const refreshCharge = useRefreshCharge();
  const columns = recordColumns[side];
  const [isOpened, setIsOpened] = useState(true);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [expanded, setExpanded] = useState<ExpandedState>({});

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
        side,
        toggleMergeCharge,
        mergeSelectedCharges,
        cumulativeVat,
        cumulativeAmount,
        onChargeChanged: refreshCharge,
        onChargeDeleted: onReportChanged,
      });
    }

    return rows;
  }, [
    records,
    side,
    toggleMergeCharge,
    mergeSelectedCharges,
    rowFilter,
    refreshCharge,
    onReportChanged,
  ]);

  const table = useTable({
    features: tableFeaturesConfig,
    data: tableData,
    columns,
    getRowId: row => row.data.id,
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onExpandedChange: setExpanded,
    getRowCanExpand: () => true,
    autoResetExpanded: false,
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
          {side === 'income' ? t('Income') : t('Deductible expenses')}
        </h2>
      </div>
      {isOpened && (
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
                        className="h-auto p-0 text-xs whitespace-normal text-start hover:bg-transparent"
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
                const chargeId = row.original.data.charge.id;
                const isExpanded = row.getIsExpanded();
                return (
                  <Fragment key={row.id}>
                    <TableRow
                      className="cursor-pointer"
                      aria-expanded={isExpanded}
                      // Anywhere on the row that is not a control opens or closes the charge, as
                      // on All Charges; the expand button stays the keyboard's way in.
                      onClick={(event): void => {
                        if (isRowToggleClick(event)) {
                          row.toggleExpanded();
                        }
                      }}
                    >
                      {row.getVisibleCells().map(cell => (
                        <TableCell key={cell.id} className="px-1 py-1 whitespace-normal">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </TableCell>
                      ))}
                    </TableRow>
                    {isExpanded && (
                      <TableRow>
                        <TableCell colSpan={row.getVisibleCells().length}>
                          {/* `w-0 min-w-full` keeps the wide panel from stretching the table. */}
                          <div className="w-0 min-w-full overflow-x-auto [&_th]:whitespace-normal [&_td]:whitespace-normal">
                            <Card className="w-full shadow-lg">
                              <RowExpansion
                                chargeId={chargeId}
                                expandAll={false}
                                batchDetails={undefined}
                                onChange={(): void => refreshCharge(chargeId, true)}
                                onChargeDeleted={onReportChanged}
                              />
                            </Card>
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  {t('No results.')}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}
    </Card>
  );
};
