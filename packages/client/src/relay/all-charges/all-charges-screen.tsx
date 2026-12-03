import {
  Suspense,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { PanelTopClose, PanelTopOpen } from 'lucide-react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { fetchQuery, graphql, useLazyLoadQuery, useRelayEnvironment } from 'react-relay';
import { createOperationDescriptor, getRequest } from 'relay-runtime';
import type { RowSelectionState } from '@tanstack/react-table';
import type {
  AllChargesScreenQuery,
  AllChargesScreenQuery$variables,
} from '../__generated__/AllChargesScreenQuery.graphql.js';
import {
  ChargesFilters,
  useChargesFilter,
} from '../../components/charges/charges-filters/index.js';
import { MergeChargesButton, Tooltip } from '../../components/common/index.js';
import { PageLayout } from '../../components/layout/page-layout.js';
import { AccounterBarSpinner } from '../../components/ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../components/ui/alert.js';
import { Button } from '../../components/ui/button.js';
import { LoadingOverlay } from '../../components/ui/overlay.js';
import type { ChargeFilter } from '../../gql/graphql.js';
import { isObjectEmpty } from '../../helpers/form.js';
import { FiltersContext } from '../../providers/filters-context.js';
import { getRelayEnvironment, RelayProvider } from '../environment.js';
import { lastSentAt, noteFetched } from '../network.js';
import { CHARGES_WINDOW_SIZE, ChargesList, type ChargesListHandle } from './charges-list.js';

const allChargesQuery = graphql`
  query AllChargesScreenQuery($filters: ChargeFilter, $first: Int!) {
    ...ChargesList_query @arguments(filters: $filters, first: $first)
  }
`;

/** The query variables for a filter. The route loader and the screen must build the same ones. */
export function allChargesVariables(
  filter: Partial<ChargeFilter>,
): AllChargesScreenQuery$variables {
  return { filters: filter, first: CHARGES_WINDOW_SIZE };
}

/** How long a preloaded result is kept for a screen that has not mounted yet. */
const PRELOAD_HOLD_MS = 30_000;

/** A list read from the store is shown as it is when it was fetched less than this long ago. */
const STALE_MS = 30_000;

/**
 * Starts the screen's query before the screen renders, for the route loader. The screen reads the
 * same query with the same variables, so it joins this request instead of sending its own.
 */
export function preloadAllCharges(filter: Partial<ChargeFilter>): void {
  const environment = getRelayEnvironment();
  const variables = allChargesVariables(filter);
  const operation = createOperationDescriptor(getRequest(allChargesQuery), variables);
  // Keeps the result in the store until the screen holds it itself.
  const hold = environment.retain(operation);
  setTimeout(() => hold.dispose(), PRELOAD_HOLD_MS);
  fetchQuery<AllChargesScreenQuery>(environment, allChargesQuery, variables, {
    fetchPolicy: 'network-only',
  }).subscribe({
    // The screen reports a failure when it reads the query.
    error: () => undefined,
  });
}

/** The All Charges screen. It reads the server through Relay; see `src/relay/README.md`. */
export const AllCharges = (): ReactElement => (
  <RelayProvider>
    <AllChargesScreen />
  </RelayProvider>
);

const AllChargesScreen = (): ReactElement => {
  const { setFiltersContext } = useContext(FiltersContext);
  const [isAllOpened, setIsAllOpened] = useState(false);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [filter, setFilter] = useChargesFilter();
  // Nothing is fetched until a filter is applied: the list is too large to load unfiltered.
  const isFilterApplied = !isObjectEmpty(filter);

  const [attempt, setAttempt] = useState(0);
  // The list on screen, for the actions in the bar above it.
  const [list, setList] = useState<ChargesListHandle | null>(null);

  const resetMergeList = useCallback((): void => {
    setRowSelection({});
  }, []);

  // A merge removes charges from the list, so the list loads again once it is done. Each selected
  // charge carries the callback and the merge button calls every one; Relay sends the identical
  // requests once.
  const mergeSelectedCharges = useMemo(
    () =>
      Object.entries(rowSelection)
        .filter(([, isSelected]) => isSelected)
        .map(([id]) => ({ id, onChange: (): void => list?.refetch() })),
    [rowSelection, list],
  );

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-x-5">
        {/* The list loads more as it is scrolled, so the bar has no pager. */}
        <ChargesFilters
          filter={filter}
          setFilter={setFilter}
          activePage={0}
          setPage={noPage}
          initiallyOpened={!isFilterApplied}
        />
        <Tooltip content="Expand all accounts">
          <Button
            variant="outline"
            size="icon"
            className="size-7.5"
            onClick={(): void => setIsAllOpened(i => !i)}
          >
            {isAllOpened ? (
              <PanelTopClose className="size-5" />
            ) : (
              <PanelTopOpen className="size-5" />
            )}
          </Button>
        </Tooltip>
        <MergeChargesButton selected={mergeSelectedCharges} resetMergeList={resetMergeList} />
      </div>,
    );
  }, [
    filter,
    isFilterApplied,
    isAllOpened,
    setFiltersContext,
    setFilter,
    mergeSelectedCharges,
    resetMergeList,
  ]);

  return (
    <PageLayout title="All Charges" description="Manage charges">
      {isFilterApplied ? (
        // A list that failed to load says so in place, with a way to try again. A new filter
        // clears it too.
        <ErrorBoundary
          resetKeys={[filter]}
          onReset={() => setAttempt(current => current + 1)}
          fallbackRender={ListError}
        >
          <Suspense fallback={<AccounterBarSpinner className="self-center" />}>
            <FilteredCharges
              filter={filter}
              attempt={attempt}
              rowSelection={rowSelection}
              onRowSelectionChange={setRowSelection}
              isAllOpened={isAllOpened}
              onListHandle={setList}
            />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <span>Please apply filters</span>
      )}
    </PageLayout>
  );
};

const noPage = (): void => undefined;

function ListError({ resetErrorBoundary }: FallbackProps): ReactElement {
  return (
    <Alert variant="destructive">
      <AlertTitle>The charges could not be loaded</AlertTitle>
      <AlertDescription>
        <Button variant="outline" size="sm" onClick={resetErrorBoundary}>
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  );
}

type FilteredChargesProps = {
  filter: ChargeFilter;
  /** Counts the tries after a failure; a new number makes the screen ask the server again. */
  attempt: number;
  rowSelection: RowSelectionState;
  onRowSelectionChange: React.Dispatch<React.SetStateAction<RowSelectionState>>;
  isAllOpened: boolean;
  onListHandle: (handle: ChargesListHandle | null) => void;
};

function FilteredCharges({
  filter,
  attempt,
  onListHandle,
  ...listProps
}: FilteredChargesProps): ReactElement {
  // Deferring the filter makes a change of filter a background render: the rows of the previous
  // filter stay on screen, under the overlay, until the new ones are ready.
  const shownFilter = useDeferredValue(filter);
  const variables = useMemo(() => allChargesVariables(shownFilter), [shownFilter]);
  // Rows the store already has (a filter shown earlier, or the route loader's request) show at
  // once, with no request.
  const data = useLazyLoadQuery<AllChargesScreenQuery>(allChargesQuery, variables, {
    fetchPolicy: 'store-or-network',
    // Relay keeps a failed read; a new key makes it read again.
    fetchKey: attempt,
  });

  const list = useRef<ChargesListHandle | null>(null);
  const setList = useCallback(
    (handle: ChargesListHandle | null): void => {
      list.current = handle;
      onListHandle(handle);
    },
    [onListHandle],
  );

  // When those rows were fetched a while ago, the list loads them again: all the rows it has, not
  // only its first window. A new store (another user or business scope) has just fetched them.
  const environment = useRelayEnvironment();
  useEffect(() => {
    const { name } = getRequest(allChargesQuery).params;
    if (Date.now() - (lastSentAt(name, variables) ?? 0) > STALE_MS) {
      noteFetched(name, variables);
      list.current?.refetch();
    }
  }, [environment, variables]);

  return (
    <div className="relative">
      <LoadingOverlay visible={shownFilter !== filter} blur={1} />
      <ChargesList query={data} onHandle={setList} {...listProps} />
    </div>
  );
}
