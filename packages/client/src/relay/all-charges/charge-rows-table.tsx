import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import {
  flexRender,
  useTable,
  type ColumnFiltersState,
  type ExpandedState,
  type OnChangeFn,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import type {
  ChargeRows_charges$data,
  ChargeRows_charges$key,
} from '../__generated__/ChargeRows_charges.graphql.js';
import type { ChargeRowsDeferred_charge$data } from '../__generated__/ChargeRowsDeferred_charge.graphql.js';
import type { ChargeRowsDiscussions_charge$data } from '../__generated__/ChargeRowsDiscussions_charge.graphql.js';
import type { ChargeRowsTable_charges$key } from '../__generated__/ChargeRowsTable_charges.graphql.js';
import { columns } from '../../components/charges/columns.js';
import { DownloadChargesCsv } from '../../components/charges/download-charges-csv.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table.js';
import { t } from '../../i18n/index.js';
import { paginatedTableFeaturesConfig } from '../../lib/table-features.js';
import { ChargeRefreshProvider } from '../../providers/charge-refresh.js';
import { useStoreFragments } from '../use-store-fragment.js';
import {
  chargeRowDeferredFragment,
  chargeRowDiscussionsFragment,
  chargeRowsFragment,
  toChargeRow,
} from './charge-rows.js';
import { ChargesListRow, useRefreshCharge } from './charges-list.js';
import { usePrefetchChargeDetails, usePrefetchOnApproach } from './prefetch-on-approach.js';

/**
 * A list of charges that is all there at once (a field of the parent that returns charges, not a
 * connection): the All Charges rows, their cells, their details and their prefetch, without the
 * paging. The slow parts of each row arrive on their own (`@defer`).
 */
const chargeRowsTableFragment = graphql`
  fragment ChargeRowsTable_charges on Charge @relay(plural: true) {
    id
    ...ChargeRows_charges
    ...ChargeRowsDeferred_charge @defer
    ...ChargeRowsDiscussions_charge @defer
  }
`;

type Props = {
  charges: ChargeRowsTable_charges$key;
  /** Shared with the other lists of the screen, for actions across them (merge). */
  rowSelection: RowSelectionState;
  onRowSelectionChange: OnChangeFn<RowSelectionState>;
  /**
   * After a charge was deleted, or its details changed what the screen lists it under: the screen
   * reads its lists again.
   */
  onListChanged: () => void;
  /** Offers the rows as a CSV file. */
  showExport?: boolean;
  /** Shows only the charges it accepts (a screen's search); all of them when unset. */
  rowFilter?: (charge: ChargeRows_charges$data[number]) => boolean;
};

/**
 * Charges in Relay's store, for a screen that saves through the Relay charge hooks
 * (`RelayChargeHooksProvider`): their payloads are in the store as they arrive, so a row needs no
 * request after an edit that handed back its charge or its status. After any other edit the row
 * reads its charge again by id.
 */
export function ChargeRowsTable({
  charges,
  rowSelection,
  onRowSelectionChange,
  onListChanged,
  showExport = false,
  rowFilter,
}: Props): ReactElement {
  const nodes = useFragment(chargeRowsTableFragment, charges);
  const rowsData = useFragment<ChargeRows_charges$key>(chargeRowsFragment, nodes);
  const deferredParts = useStoreFragments<ChargeRowsDeferred_charge$data>(
    chargeRowDeferredFragment,
    nodes,
  );
  const deferredById = useMemo(
    () =>
      new Map(
        deferredParts.flatMap(deferred => (deferred ? [[deferred.id, deferred] as const] : [])),
      ),
    [deferredParts],
  );
  const discussionParts = useStoreFragments<ChargeRowsDiscussions_charge$data>(
    chargeRowDiscussionsFragment,
    nodes,
  );
  const discussionsById = useMemo(
    () => new Map(discussionParts.flatMap(part => (part ? [[part.id, part] as const] : []))),
    [discussionParts],
  );

  const refreshCharge = useRefreshCharge();
  const removeRow = useCallback(
    (chargeId: string) => {
      onRowSelectionChange(current => {
        if (!(chargeId in current)) {
          return current;
        }
        const { [chargeId]: _removed, ...rest } = current;
        return rest;
      });
      onListChanged();
    },
    [onRowSelectionChange, onListChanged],
  );

  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [expanded, setExpanded] = useState<ExpandedState>({});

  const rows = useMemo(
    () =>
      (rowFilter ? rowsData.filter(rowFilter) : rowsData).map(charge => {
        const refresh = (): void => refreshCharge(charge.id, false);
        return toChargeRow(
          charge,
          deferredById.get(charge.id),
          {
            onChange: refresh,
            // The Relay mutation filed the charge it handed back; without one, read the row again.
            onSaved: saved => {
              if (!saved) {
                refresh();
              }
            },
            // The Relay mutation set the status on the charge.
            onApprovalSaved: () => undefined,
            onChangeWithExpansion: detailsOpen => refreshCharge(charge.id, detailsOpen),
            onDelete: () => removeRow(charge.id),
          },
          discussionsById.get(charge.id),
        );
      }),
    [rowsData, rowFilter, deferredById, discussionsById, refreshCharge, removeRow],
  );

  // A charge's details are fetched as the pointer heads for its row, as on All Charges.
  const prefetchDetails = usePrefetchChargeDetails();
  const prefetchClosedRow = useCallback(
    (chargeId: string) => {
      if (expanded !== true && !expanded[chargeId]) {
        prefetchDetails(chargeId);
      }
    },
    [expanded, prefetchDetails],
  );
  const approach = usePrefetchOnApproach(prefetchClosedRow);

  const table = useTable({
    features: paginatedTableFeaturesConfig,
    data: rows,
    columns,
    getRowId: row => row.id,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onExpandedChange: setExpanded,
    getRowCanExpand: () => true,
    autoResetExpanded: false,
    enableRowSelection: true,
    onRowSelectionChange,
    state: {
      sorting,
      columnFilters,
      rowSelection,
      expanded,
      // Every row shows: the list is not paged. (The shared columns are typed for the paginated
      // feature set.)
      pagination: { pageIndex: 0, pageSize: Math.max(rows.length, 1) },
    },
  });

  const chargeIds = useMemo(() => rows.map(row => row.id), [rows]);
  const { rows: tableRows } = table.getRowModel();

  return (
    <ChargeRefreshProvider>
      <div className="flex flex-col w-full">
        {showExport && (
          <div className="flex items-center justify-end gap-3 pb-2">
            <span className="text-sm text-muted-foreground">
              {t('{count} charges', { count: rows.length })}
            </span>
            <DownloadChargesCsv chargeIds={chargeIds} />
          </div>
        )}
        <div className="overflow-clip rounded-md border w-full bg-white " {...approach}>
          <Table className="[&_th]:whitespace-normal [&_td]:whitespace-normal [&_th_button]:h-auto [&_th_button]:min-h-8 [&_th_button]:shrink [&_th_button]:py-1 [&_th_button]:text-start [&_th_button]:whitespace-normal">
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
              {tableRows.length ? (
                tableRows.map(row => (
                  <ChargesListRow
                    key={row.id}
                    row={row}
                    expanded={row.getIsExpanded()}
                    selected={row.getIsSelected()}
                    expandAll={false}
                    batchDetails={undefined}
                    refreshCharge={refreshCharge}
                    removeRow={removeRow}
                  />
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
      </div>
    </ChargeRefreshProvider>
  );
}
