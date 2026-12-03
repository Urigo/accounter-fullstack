import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactElement,
} from 'react';
import {
  commitLocalUpdate,
  fetchQuery,
  graphql,
  useFragment,
  usePaginationFragment,
  useRelayEnvironment,
} from 'react-relay';
import { ConnectionHandler } from 'relay-runtime';
import {
  flexRender,
  useTable,
  type ColumnFiltersState,
  type ExpandedState,
  type OnChangeFn,
  type Row,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import type { ChargeRows_charges$key } from '../__generated__/ChargeRows_charges.graphql.js';
import type {
  ChargeRowsDeferred_charge$data,
  ChargeRowsDeferred_charge$key,
} from '../__generated__/ChargeRowsDeferred_charge.graphql.js';
import type { ChargeRowsRefetchQuery } from '../__generated__/ChargeRowsRefetchQuery.graphql.js';
import type { ChargesList_query$key } from '../__generated__/ChargesList_query.graphql.js';
import type { ChargesListPaginationQuery } from '../__generated__/ChargesListPaginationQuery.graphql.js';
import { ChargeExtendedInfo } from '../../components/charges/charge-extended-info.js';
import { BatchChargesExtendedInfoProvider } from '../../components/charges/charges-extended-info-loader.js';
import type { ChargeRow } from '../../components/charges/charges-table.js';
import { columns } from '../../components/charges/columns.js';
import { DownloadChargesCsv } from '../../components/charges/download-charges-csv.js';
import { AccounterBarSpinner } from '../../components/ui/accounter-spinner.js';
import { Button } from '../../components/ui/button.js';
import { Card } from '../../components/ui/card.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table.js';
import {
  paginatedTableFeaturesConfig,
  type PaginatedTableFeaturesConfig,
} from '../../lib/table-features.js';
import { ChargeRefreshProvider, useRegisterChargeRefresh } from '../../providers/charge-refresh.js';
import {
  chargeRowDeferredFragment,
  chargeRowRefetchQuery,
  chargeRowsFragment,
  toChargeRow,
} from './charge-rows.js';

/** How many charges one request asks for: the first window, and each one loaded on scroll. */
export const CHARGES_WINDOW_SIZE = 30;

/** The most the server returns in one request (`MAX_CHARGES_CONNECTION_SIZE`). */
const MAX_WINDOW_SIZE = 500;

/** Start loading the next window when the end of the list is this close to the viewport. */
const LOAD_AHEAD = '800px';

const chargesListFragment = graphql`
  fragment ChargesList_query on Query
  @refetchable(queryName: "ChargesListPaginationQuery")
  @argumentDefinitions(
    filters: { type: "ChargeFilter" }
    first: { type: "Int!" }
    after: { type: "String" }
  ) {
    charges(filters: $filters, first: $first, after: $after)
      @connection(key: "ChargesList_charges", filters: ["filters"]) {
      __id
      totalCount
      edges {
        node {
          id
          ...ChargeRows_charges
          ...ChargeRowsDeferred_charge @defer
        }
      }
    }
  }
`;

/** What the screen around the list can ask of it. */
export type ChargesListHandle = {
  /** Loads the list again from the server, keeping as many rows as are on screen. */
  refetch: () => void;
};

type Props = {
  query: ChargesList_query$key;
  rowSelection: RowSelectionState;
  onRowSelectionChange: OnChangeFn<RowSelectionState>;
  /** Whether every charge is expanded (the screen's expand-all button). */
  isAllOpened: boolean;
  /** Receives the list's handle while it is mounted, and null when it goes. */
  onHandle: (handle: ChargesListHandle | null) => void;
};

export function ChargesList({
  query,
  rowSelection,
  onRowSelectionChange,
  isAllOpened,
  onHandle,
}: Props): ReactElement {
  const environment = useRelayEnvironment();
  const { data, loadNext, hasNext, isLoadingNext, refetch } = usePaginationFragment<
    ChargesListPaginationQuery,
    ChargesList_query$key
  >(chargesListFragment, query);
  const connection = data.charges;
  const nodes = useMemo(() => connection.edges.map(edge => edge.node), [connection.edges]);
  const rowsData = useFragment<ChargeRows_charges$key>(chargeRowsFragment, nodes);

  // Each row's deferred part, as it arrives (see `DeferredRowParts`).
  const [deferredById, setDeferredById] = useState<
    ReadonlyMap<string, ChargeRowsDeferred_charge$data>
  >(new Map());
  const onDeferred = useCallback((deferred: ChargeRowsDeferred_charge$data) => {
    setDeferredById(current =>
      current.get(deferred.id) === deferred ? current : new Map(current).set(deferred.id, deferred),
    );
  }, []);

  // Charges whose row is being fetched again, so their open expansion reloads with them.
  const [refetching, setRefetching] = useState<ReadonlySet<string>>(new Set());

  const refetchRow = useCallback(
    (chargeId: string) => {
      setRefetching(current => new Set(current).add(chargeId));
      const done = (): void =>
        setRefetching(current => {
          const next = new Set(current);
          next.delete(chargeId);
          return next;
        });
      fetchQuery<ChargeRowsRefetchQuery>(
        environment,
        chargeRowRefetchQuery,
        { id: chargeId },
        { fetchPolicy: 'network-only' },
      ).subscribe({
        // The row and the store are up to date once the first part is in; the deferred part
        // follows on its own.
        next: done,
        error: done,
      });
    },
    [environment],
  );

  const connectionId = connection.__id;
  const removeRow = useCallback(
    (chargeId: string) => {
      // The charge is gone on the server. Take it out of the list in the store too, or the next
      // read of the connection would bring the row back.
      commitLocalUpdate(environment, store => {
        const record = store.get(connectionId);
        if (record) {
          ConnectionHandler.deleteNode(record, chargeId);
          const total = record.getValue('totalCount');
          if (typeof total === 'number') {
            record.setValue(Math.max(total - 1, 0), 'totalCount');
          }
        }
        store.delete(chargeId);
      });
      onRowSelectionChange(current => {
        if (!(chargeId in current)) {
          return current;
        }
        const { [chargeId]: _removed, ...rest } = current;
        return rest;
      });
    },
    [environment, connectionId, onRowSelectionChange],
  );

  const charges = useMemo(
    () =>
      rowsData.map(charge => {
        const refresh = (): void => refetchRow(charge.id);
        return toChargeRow(charge, deferredById.get(charge.id), {
          onChange: refresh,
          // The edits that hand back the row still do so to urql, which this list does not read,
          // so the row is fetched again like after any other edit.
          onSaved: refresh,
          onChangeWithExpansion: refresh,
          onDelete: () => removeRow(charge.id),
        });
      }),
    [rowsData, deferredById, refetchRow, removeRow],
  );

  const [, startTransition] = useTransition();
  const loaded = charges.length;
  // The handle is one object for as long as the list is mounted, so it reads what it needs at the
  // time it is called.
  const latest = useRef({ refetch, loaded });
  useEffect(() => {
    latest.current = { refetch, loaded };
  });
  useEffect(() => {
    onHandle({
      refetch: () =>
        // In a transition, so the rows stay on screen while the list loads again.
        startTransition(() => {
          const { refetch: refetchNow, loaded: loadedNow } = latest.current;
          refetchNow(
            { first: Math.min(Math.max(loadedNow, CHARGES_WINDOW_SIZE), MAX_WINDOW_SIZE) },
            { fetchPolicy: 'network-only' },
          );
        }),
    });
    return () => onHandle(null);
  }, [onHandle]);

  const loadMore = useCallback(() => {
    if (hasNext && !isLoadingNext) {
      loadNext(CHARGES_WINDOW_SIZE);
    }
  }, [hasNext, isLoadingNext, loadNext]);
  const endRef = useNearViewport(loadMore, loaded);

  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [expanded, setExpanded] = useState<ExpandedState>({});
  useEffect(() => {
    setExpanded(isAllOpened || {});
  }, [isAllOpened]);

  const table = useTable({
    features: paginatedTableFeaturesConfig,
    data: charges,
    columns,
    getRowId: row => row.id,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onExpandedChange: setExpanded,
    // The expansion is a detail panel, not child rows, so every row is declared expandable.
    getRowCanExpand: () => true,
    autoResetExpanded: false,
    enableRowSelection: true,
    onRowSelectionChange,
    state: {
      sorting,
      columnFilters,
      rowSelection,
      expanded,
      // The table never pages on its own: it shows every charge loaded so far, and scrolling
      // loads more. (The shared columns are typed for the paginated feature set.)
      pagination: { pageIndex: 0, pageSize: Math.max(loaded, 1) },
    },
  });

  const chargeIds = useMemo(() => charges.map(charge => charge.id), [charges]);
  const selectedIds = Object.keys(rowSelection).filter(id => rowSelection[id]);
  const exportIds = selectedIds.length > 0 ? selectedIds : chargeIds;
  const { rows } = table.getRowModel();

  return (
    <ChargeRefreshProvider>
      <BatchChargesExtendedInfoProvider chargeIds={chargeIds} active={isAllOpened}>
        {nodes.map(node => (
          <Suspense key={node.id} fallback={null}>
            <DeferredRowParts charge={node} onRead={onDeferred} />
          </Suspense>
        ))}
        <div className="flex flex-col gap-2 w-full">
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground" data-testid="charges-count">
              Showing {loaded} of {connection.totalCount} charges
            </span>
            <DownloadChargesCsv chargeIds={exportIds} />
          </div>
          <div className="overflow-hidden rounded-md border w-full">
            <Table className="[&_th]:whitespace-normal [&_td]:whitespace-normal [&_th_button]:whitespace-normal">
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
                    <TableHead />
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {rows.length ? (
                  rows.map(row => (
                    <ChargesListRow
                      key={row.id}
                      row={row}
                      refetching={refetching.has(row.id)}
                      removeRow={removeRow}
                    />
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
          </div>
          {hasNext && (
            <div ref={endRef} className="flex h-12 items-center justify-center">
              {isLoadingNext ? (
                <AccounterBarSpinner />
              ) : (
                <Button variant="outline" size="sm" onClick={loadMore}>
                  Load more charges
                </Button>
              )}
            </div>
          )}
        </div>
      </BatchChargesExtendedInfoProvider>
    </ChargeRefreshProvider>
  );
}

/**
 * Reads one row's deferred part and hands it to the list. A component of its own, outside the
 * table: reading a deferred fragment suspends until it arrives, and the row must not wait for it.
 */
function DeferredRowParts({
  charge,
  onRead,
}: {
  charge: ChargeRowsDeferred_charge$key;
  onRead: (deferred: ChargeRowsDeferred_charge$data) => void;
}): null {
  const deferred = useFragment<ChargeRowsDeferred_charge$key>(chargeRowDeferredFragment, charge);
  useEffect(() => {
    onRead(deferred);
  }, [deferred, onRead]);
  return null;
}

function ChargesListRow({
  row,
  refetching,
  removeRow,
}: {
  row: Row<PaginatedTableFeaturesConfig, ChargeRow>;
  refetching: boolean;
  removeRow: (chargeId: string) => void;
}): ReactElement {
  // A mutation elsewhere on the screen that touched several charges refreshes each through this.
  useRegisterChargeRefresh(row.original.id, row.original.onChange);

  return (
    <>
      <TableRow className="w-fit max-w-full" data-charge-id={row.original.id}>
        {row.getVisibleCells().map(cell => (
          <TableCell key={cell.id}>
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </TableCell>
        ))}
      </TableRow>
      {row.getIsExpanded() && (
        <TableRow>
          <TableCell colSpan={row.getVisibleCells().length}>
            {/* `w-0 min-w-full` keeps the wide panel from stretching the table sideways. */}
            <div className="w-0 min-w-full overflow-x-auto [&_th]:whitespace-normal [&_td]:whitespace-normal">
              <Card className="w-full shadow-lg">
                <ChargeExtendedInfo
                  chargeID={row.original.id}
                  onChange={row.original.onChange}
                  onChargeDeleted={removeRow}
                  fetching={refetching}
                />
              </Card>
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

/**
 * Calls `onNear` when the element it is attached to comes within `LOAD_AHEAD` of the viewport.
 * An observer reports a change, not a state, so it is set up again whenever `resetKey` changes:
 * after a window loaded, an end that is still near the viewport is reported once more.
 */
function useNearViewport(
  onNear: () => void,
  resetKey: unknown,
): (element: HTMLElement | null) => void {
  const latest = useRef(onNear);
  useEffect(() => {
    latest.current = onNear;
  });
  const [element, setElement] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!element || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          latest.current();
        }
      },
      // The margin widens the root's box, and only the root's: with the viewport as root, the
      // app's own scrolling container would still clip the element until it is really in view.
      { root: scrollParentOf(element), rootMargin: LOAD_AHEAD },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, resetKey]);
  return setElement;
}

/** The nearest ancestor that scrolls vertically; null (the viewport) when the page itself does. */
function scrollParentOf(element: HTMLElement): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) {
      return parent;
    }
  }
  return null;
}
