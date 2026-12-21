import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type MouseEvent,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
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
import type { ChargeExpansion_charge$key } from '../__generated__/ChargeExpansion_charge.graphql.js';
import type { ChargeRows_charges$key } from '../__generated__/ChargeRows_charges.graphql.js';
import type { ChargeRowsBatchRefetchQuery } from '../__generated__/ChargeRowsBatchRefetchQuery.graphql.js';
import type { ChargeRowsDeferred_charge$data } from '../__generated__/ChargeRowsDeferred_charge.graphql.js';
import type { ChargeRowsDiscussions_charge$data } from '../__generated__/ChargeRowsDiscussions_charge.graphql.js';
import type { ChargeRowsRefetchQuery } from '../__generated__/ChargeRowsRefetchQuery.graphql.js';
import type { ChargesList_query$key } from '../__generated__/ChargesList_query.graphql.js';
import type { ChargesListPaginationQuery } from '../__generated__/ChargesListPaginationQuery.graphql.js';
import type { ChargeRow } from '../../components/charges/charges-table.js';
import { columns } from '../../components/charges/columns.js';
import { DownloadChargesCsv } from '../../components/charges/download-charges-csv.js';
import { isRowToggleClick } from '../../components/charges/row-toggle-click.js';
import { dropRowClassName, useChargeFileDrop } from '../../components/common/index.js';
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
import { useHeightVariable } from '../../hooks/use-height-variable.js';
import {
  paginatedTableFeaturesConfig,
  type PaginatedTableFeaturesConfig,
} from '../../lib/table-features.js';
import { cn } from '../../lib/utils.js';
import { ChargeRefreshProvider, useRegisterChargeRefresh } from '../../providers/charge-refresh.js';
import { forgetSent } from '../network.js';
import { useStoreFragments } from '../use-store-fragment.js';
import { chargeExpansionQuery } from './charge-expansion.js';
import {
  chargeRowDeferredFragment,
  chargeRowDiscussionsFragment,
  chargeRowRefetchQuery,
  chargeRowsBatchRefetchQuery,
  chargeRowsFragment,
  toChargeRow,
  writeAccountantApproval,
  writeSavedCharge,
} from './charge-rows.js';
import { usePrefetchChargeDetails, usePrefetchOnApproach } from './prefetch-on-approach.js';
import { ExpandAllDetails, RowExpansion, type BatchDetails } from './row-expansion.js';
import { SelectionBar } from './selection-bar.js';

const NO_DETAILS: BatchDetails = new Map();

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
          ...ChargeRowsDiscussions_charge @defer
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
  /**
   * Where the charges count and the CSV download go: the screen's filters bar, outside the list,
   * which stays on screen as the list scrolls. Without one the list shows its count above the rows
   * and offers no download.
   */
  actionsContainer?: HTMLElement | null;
};

export function ChargesList({
  query,
  rowSelection,
  onRowSelectionChange,
  isAllOpened,
  onHandle,
  actionsContainer,
}: Props): ReactElement {
  const environment = useRelayEnvironment();
  const { data, loadNext, hasNext, isLoadingNext, refetch } = usePaginationFragment<
    ChargesListPaginationQuery,
    ChargesList_query$key
  >(chargesListFragment, query);
  const connection = data.charges;
  const nodes = useMemo(() => connection.edges.map(edge => edge.node), [connection.edges]);
  const rowsData = useFragment<ChargeRows_charges$key>(chargeRowsFragment, nodes);

  // Each row's deferred part, once it has arrived.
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

  // Each row's discussion counter, once it has arrived. A part of its own, so it shows as soon as
  // it is in, whether or not the slower fields above are.
  const discussionParts = useStoreFragments<ChargeRowsDiscussions_charge$data>(
    chargeRowDiscussionsFragment,
    nodes,
  );
  const discussionsById = useMemo(
    () => new Map(discussionParts.flatMap(part => (part ? [[part.id, part] as const] : []))),
    [discussionParts],
  );

  const refreshCharge = useRefreshCharge();

  // Several charges read again in one request, after an action on many at once (see
  // `ChargeRefreshProvider`). Resolves once the whole response is in, deferred parts included, so
  // the provider never has more than a few of these in flight.
  const refreshCharges = useCallback(
    (chargeIds: string[]) => {
      for (const chargeId of chargeIds) {
        forgetSent(getRequest(chargeExpansionQuery).params.name, { id: chargeId });
      }
      return new Promise<void>((resolve, reject) => {
        fetchQuery<ChargeRowsBatchRefetchQuery>(
          environment,
          chargeRowsBatchRefetchQuery,
          { ids: chargeIds },
          { fetchPolicy: 'network-only' },
        ).subscribe({ complete: resolve, error: reject });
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

  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [expanded, setExpanded] = useState<ExpandedState>(() => isAllOpened || {});
  // Expand all / collapse all resets the rows' own choices. Set while rendering, not in an effect,
  // so the rows render once with it.
  const [expandedFor, setExpandedFor] = useState(isAllOpened);
  if (expandedFor !== isAllOpened) {
    setExpandedFor(isAllOpened);
    setExpanded(isAllOpened || {});
  }

  const charges = useMemo(
    () =>
      rowsData.map(charge => {
        const refresh = (): void => refreshCharge(charge.id, false);
        return toChargeRow(
          charge,
          deferredById.get(charge.id),
          {
            onChange: refresh,
            // An edit whose mutation handed the row back: it goes into the store, and the row
            // follows the store. The mutation itself ran through urql, like every other.
            onSaved: saved => (saved ? writeSavedCharge(environment, saved) : refresh()),
            onApprovalSaved: status => writeAccountantApproval(environment, charge.id, status),
            // An action on the row that changes what its details show (a document dropped on it).
            // The open details are fetched again too.
            onChangeWithExpansion: detailsOpen => refreshCharge(charge.id, detailsOpen),
            onDelete: () => removeRow(charge.id),
          },
          discussionsById.get(charge.id),
        );
      }),
    [rowsData, deferredById, discussionsById, environment, refreshCharge, removeRow],
  );

  // A charge's details are fetched as the pointer heads for its row, so they are there when it is
  // opened. Not for a row that is open already, nor when every row is: those have theirs.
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

  // With every row expanded, the details of all of them come from batched requests.
  const [batchDetails, setBatchDetails] = useState<BatchDetails>(NO_DETAILS);
  const addBatchDetails = useCallback((details: BatchDetails) => {
    setBatchDetails(current => new Map([...current, ...details]));
  }, []);
  const clearBatchDetails = useCallback(() => setBatchDetails(NO_DETAILS), []);

  const [, startTransition] = useTransition();
  const loaded = charges.length;
  // The handle is one object for as long as the list is mounted, so it reads what it needs at the
  // time it is called.
  const latest = useRef({ refetch, loaded });
  useEffect(() => {
    latest.current = { refetch, loaded };
  });
  const refetchList = useCallback(
    () =>
      // In a transition, so the rows stay on screen while the list loads again.
      startTransition(() => {
        const { refetch: refetchNow, loaded: loadedNow } = latest.current;
        refetchNow(
          { first: Math.min(Math.max(loadedNow, CHARGES_WINDOW_SIZE), MAX_WINDOW_SIZE) },
          { fetchPolicy: 'network-only' },
        );
      }),
    [],
  );
  useEffect(() => {
    onHandle({ refetch: refetchList });
    return () => onHandle(null);
  }, [onHandle, refetchList]);

  const loadMore = useCallback(() => {
    if (hasNext && !isLoadingNext) {
      loadNext(CHARGES_WINDOW_SIZE);
    }
  }, [hasNext, isLoadingNext, loadNext]);
  const endRef = useNearViewport(loadMore, loaded);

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
  const hasSelection = selectedIds.length > 0;
  const exportIds = hasSelection ? selectedIds : chargeIds;
  const clearSelection = useCallback(() => onRowSelectionChange({}), [onRowSelectionChange]);
  // Only the column header reads the toolbar's height, so the variable is set on it alone: set on
  // the list, a change would restyle every row.
  const tableHeader = useRef<HTMLTableSectionElement | null>(null);
  const toolbarHeight = useHeightVariable('--charges-toolbar-height', tableHeader);
  const { rows } = table.getRowModel();
  const chargesCount = (
    <span className="shrink-0 text-sm text-muted-foreground" data-testid="charges-count">
      Showing {loaded} of {connection.totalCount} charges
    </span>
  );

  return (
    <ChargeRefreshProvider refreshMany={refreshCharges}>
      <>
        <ExpandAllDetails
          active={isAllOpened}
          chargeIds={chargeIds}
          onDetails={addBatchDetails}
          onClear={clearBatchDetails}
        />
        <div className="flex flex-col w-full">
          {actionsContainer &&
            createPortal(
              <>
                {chargesCount}
                <DownloadChargesCsv chargeIds={exportIds} />
              </>,
              actionsContainer,
            )}
          {/* One row whatever is selected: the bar shows up in it, so the rows below never move. */}
          {/* With charges selected it sticks below the screen's filters while the list scrolls, so
              their actions stay in reach, and the column header sticks below it. */}
          <div
            ref={toolbarHeight}
            className={cn(
              'flex min-h-12 items-center gap-3 pb-2',
              hasSelection && 'sticky top-[var(--charges-filters-height,0px)] z-20 bg-gray-100',
            )}
          >
            {!actionsContainer && chargesCount}
            <div className="min-w-0 grow">
              <SelectionBar
                table={table}
                selectedIds={selectedIds}
                onMerged={refetchList}
                onClear={clearSelection}
              />
            </div>
          </div>
          {/* White, like a card on the page's grey: on grey, an unticked checkbox and the hover
              tint were barely visible. */}
          {/* Nothing between the page and the column header may scroll, or the header would stick
              inside it instead of to the page: the card clips its corners without scrolling, and the
              table's own horizontal scroll is turned off (the cells wrap, and an expanded row
              scrolls by itself). */}
          <div
            className="overflow-clip rounded-md border w-full bg-white dark:bg-gray-950 [&>[data-slot=table-container]]:overflow-visible"
            {...approach}
          >
            <Table className="[&_th]:whitespace-normal [&_td]:whitespace-normal [&_th_button]:h-auto [&_th_button]:min-h-8 [&_th_button]:shrink [&_th_button]:py-1 [&_th_button]:text-left [&_th_button]:whitespace-normal">
              <TableHeader
                ref={tableHeader}
                className={cn(
                  'sticky z-10 bg-white shadow-[0_1px_0_var(--color-border)] dark:bg-gray-950',
                  hasSelection
                    ? 'top-[calc(var(--charges-filters-height,0px)+var(--charges-toolbar-height,0px))]'
                    : 'top-[var(--charges-filters-height,0px)]',
                )}
              >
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
                {rows.length ? (
                  rows.map(row => (
                    <ChargesListRow
                      key={row.id}
                      row={row}
                      expanded={row.getIsExpanded()}
                      selected={row.getIsSelected()}
                      expandAll={isAllOpened}
                      batchDetails={isAllOpened ? batchDetails.get(row.id) : undefined}
                      refreshCharge={refreshCharge}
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
            <div ref={endRef} className="mt-2 flex h-12 items-center justify-center">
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
      </>
    </ChargeRefreshProvider>
  );
}

/**
 * One charge's row, and its details when it is open. Memoized: opening a row, or selecting it,
 * renders that row again and leaves the others alone. The row object stays the same while its
 * charge does, so what its cells read from the table's state comes in as props of its own.
 */
/**
 * Reads a charge again from the server after an edit: its row, and its details as well when they
 * are open. The store takes the answer, and whatever shows the charge follows the store.
 */
export function useRefreshCharge(): (chargeId: string, withDetails: boolean) => void {
  const environment = useRelayEnvironment();
  return useCallback(
    (chargeId: string, withDetails: boolean) => {
      if (!withDetails) {
        // Details the store has from before the edit (a prefetch as the pointer went to the row's
        // controls) are out of date now: opening the row must ask again, not show them as fresh.
        forgetSent(chargeExpansionQuery, { id: chargeId });
      }
      fetchQuery<ChargeRowsRefetchQuery>(
        environment,
        chargeRowRefetchQuery,
        { id: chargeId, withDetails },
        { fetchPolicy: 'network-only' },
      ).subscribe({});
    },
    [environment],
  );
}

export const ChargesListRow = memo(function ChargesListRow({
  row,
  expanded,
  selected,
  expandAll,
  batchDetails,
  refreshCharge,
  removeRow,
}: {
  row: Row<PaginatedTableFeaturesConfig, ChargeRow>;
  /** `row.getIsExpanded()`, which the row shows. */
  expanded: boolean;
  /** `row.getIsSelected()`, which its checkbox shows. */
  selected: boolean;
  expandAll: boolean;
  batchDetails: ChargeExpansion_charge$key | undefined;
  refreshCharge: (chargeId: string, withDetails: boolean) => void;
  removeRow: (chargeId: string) => void;
}): ReactElement {
  const chargeId = row.original.id;
  const refreshWithDetails = useCallback(
    () => refreshCharge(chargeId, true),
    [refreshCharge, chargeId],
  );

  // A mutation elsewhere on the screen that touched several charges refreshes each through this.
  useRegisterChargeRefresh(row.original.id, row.original.onChange);

  // Files dropped anywhere on the charge, its expansion included, upload to it.
  const { onChangeWithExpansion } = row.original;
  const onDropped = useCallback(
    () => onChangeWithExpansion(expanded),
    [onChangeWithExpansion, expanded],
  );
  const drop = useChargeFileDrop<HTMLTableRowElement>(chargeId, onDropped);
  const dropClassName = dropRowClassName(drop);
  const onRowClick = useCallback(
    (event: MouseEvent<HTMLTableRowElement>) => {
      if (isRowToggleClick(event)) {
        row.toggleExpanded();
      }
    },
    [row],
  );

  return (
    <>
      <TableRow
        className={cn(
          'w-fit max-w-full cursor-pointer data-[state=selected]:bg-blue-50 dark:data-[state=selected]:bg-blue-950/40',
          dropClassName,
        )}
        data-state={selected ? 'selected' : undefined}
        data-charge-id={row.original.id}
        aria-expanded={expanded}
        // Anywhere on the row that is not a control opens or closes it; the expand button stays
        // the keyboard's way in.
        onClick={onRowClick}
        {...drop.dropProps}
      >
        {row.getVisibleCells().map(cell => (
          <TableCell key={cell.id}>
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </TableCell>
        ))}
      </TableRow>
      {expanded && (
        <TableRow className={dropClassName} {...drop.dropProps}>
          <TableCell colSpan={row.getVisibleCells().length}>
            {/* `w-0 min-w-full` keeps the wide panel from stretching the table sideways. */}
            <div className="w-0 min-w-full overflow-x-auto [&_th]:whitespace-normal [&_td]:whitespace-normal">
              <Card className="w-full shadow-lg">
                <RowExpansion
                  chargeId={chargeId}
                  expandAll={expandAll}
                  batchDetails={batchDetails}
                  onChange={refreshWithDetails}
                  onChargeDeleted={removeRow}
                />
              </Card>
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
});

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
