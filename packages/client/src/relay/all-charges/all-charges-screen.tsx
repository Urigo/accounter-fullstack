import {
  startTransition,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { PanelTopClose, PanelTopOpen } from 'lucide-react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { fetchQuery, graphql, useRelayEnvironment } from 'react-relay';
import { createOperationDescriptor, getRequest, type Disposable } from 'relay-runtime';
import type { RowSelectionState } from '@tanstack/react-table';
import type {
  AllChargesScreenQuery,
  AllChargesScreenQuery$data,
  AllChargesScreenQuery$variables,
} from '../__generated__/AllChargesScreenQuery.graphql.js';
import {
  ChargesFilters,
  useChargesFilter,
} from '../../components/charges/charges-filters/index.js';
import { Tooltip } from '../../components/common/tooltip.js';
import { PageLayout } from '../../components/layout/page-layout.js';
import { AccounterBarSpinner } from '../../components/ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../components/ui/alert.js';
import { Button } from '../../components/ui/button.js';
import { LoadingOverlay } from '../../components/ui/overlay.js';
import type { ChargeFilter } from '../../gql/graphql.js';
import { isObjectEmpty } from '../../helpers/form.js';
import { useHeightVariable } from '../../hooks/use-height-variable.js';
import { FiltersContext } from '../../providers/filters-context.js';
import { getRelayEnvironment, RelayProvider } from '../environment.js';
import { noteFetched, wasSentRecently } from '../network.js';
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
  // The list's toolbar and column header read the filters' height, so it is set on the element
  // holding both the filters and the list.
  const stickyStack = useRef<HTMLDivElement | null>(null);
  const filtersHeight = useHeightVariable('--charges-filters-height', stickyStack);
  const [listActions, setListActions] = useState<HTMLElement | null>(null);
  const expandLabel = isAllOpened ? 'Collapse all charges' : 'Expand all charges';

  // The filters and the list's actions sit above the list, so the footer bar has nothing to show.
  useEffect(() => {
    setFiltersContext(null);
  }, [setFiltersContext]);

  return (
    <PageLayout title="All Charges" description="Manage charges">
      {/* The filters, the list's toolbar and its column header all stick to the top as the list
          scrolls, one below the other. Each passes its height down, as a CSS variable, to the
          next one's offset. */}
      <div ref={stickyStack} className="flex flex-col">
        <div
          ref={filtersHeight}
          className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 bg-gray-100 py-2"
        >
          {/* The list loads more as it is scrolled, so the bar has no pager. */}
          <ChargesFilters
            filter={filter}
            setFilter={setFilter}
            activePage={0}
            setPage={noPage}
            initiallyOpened={!isFilterApplied}
            variant="bar"
          />
          <div className="flex items-center gap-2">
            {/* The list puts its charges count and CSV download here: it knows which charges are
                loaded and selected. */}
            <div ref={setListActions} className="contents" />
            <Tooltip content={expandLabel} asChild>
              <Button
                variant="outline"
                size="icon"
                aria-label={expandLabel}
                aria-pressed={isAllOpened}
                onClick={(): void => setIsAllOpened(i => !i)}
              >
                {isAllOpened ? (
                  <PanelTopClose className="size-4" />
                ) : (
                  <PanelTopOpen className="size-4" />
                )}
              </Button>
            </Tooltip>
          </div>
        </div>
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
                actionsContainer={listActions}
              />
            </Suspense>
          </ErrorBoundary>
        ) : (
          <span>Please apply filters</span>
        )}
      </div>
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
  /** Where the list puts its actions that sit in the screen's filters bar. */
  actionsContainer: HTMLElement | null;
  /** Receives the list's handle while it is mounted. */
  onListHandle?: (handle: ChargesListHandle | null) => void;
};

type LoadedCharges = {
  variables: AllChargesScreenQuery$variables;
  data: AllChargesScreenQuery$data;
};

/**
 * The screen's query, read without suspending: null until the first rows of the first variables
 * are in the store, and after that the last variables whose rows are, so a new filter keeps the
 * previous rows on screen until its own arrive.
 *
 * `useLazyLoadQuery` would suspend, and a suspended screen shows again only after React's
 * Suspense throttle: the rows came in up to 300 ms after their data. Here the first payload sets
 * state, which React renders at once. The request joins the route loader's, as before.
 */
function useChargesQuery(
  variables: AllChargesScreenQuery$variables,
  attempt: number,
): LoadedCharges | null {
  const environment = useRelayEnvironment();
  const [loaded, setLoaded] = useState<LoadedCharges | null>(() => {
    // Rows the store already has (a filter shown earlier) show on the first render.
    const operation = createOperationDescriptor(getRequest(allChargesQuery), variables);
    return environment.check(operation).status === 'available'
      ? {
          variables,
          data: environment.lookup(operation.fragment).data as AllChargesScreenQuery$data,
        }
      : null;
  });
  const [error, setError] = useState<Error | null>(null);

  // Keeps the shown rows in the store while they are on screen.
  const shownHold = useRef<Disposable | null>(null);
  useEffect(() => () => shownHold.current?.dispose(), []);

  useEffect(() => {
    const operation = createOperationDescriptor(getRequest(allChargesQuery), variables);
    const hold = environment.retain(operation);
    let shown = false;
    const show = (): void => {
      if (shown) {
        return;
      }
      shown = true;
      shownHold.current?.dispose();
      shownHold.current = hold;
      // A transition, so React renders the rows in slices and the page stays responsive, rather
      // than in one long task.
      startTransition(() =>
        setLoaded(current =>
          current?.variables === variables
            ? current
            : {
                variables,
                data: environment.lookup(operation.fragment).data as AllChargesScreenQuery$data,
              },
        ),
      );
    };
    const subscription = fetchQuery<AllChargesScreenQuery>(
      environment,
      allChargesQuery,
      variables,
      {
        // A try after a failure asks the server again.
        fetchPolicy: attempt > 0 ? 'network-only' : 'store-or-network',
      },
    ).subscribe({ next: show, complete: show, error: setError });
    return () => {
      subscription.unsubscribe();
      if (!shown) {
        hold.dispose();
      }
    };
  }, [environment, variables, attempt]);

  if (error) {
    // For the error boundary, which offers to try again.
    throw error;
  }
  return loaded;
}

function FilteredCharges({
  filter,
  attempt,
  onListHandle,
  ...listProps
}: FilteredChargesProps): ReactElement {
  const variables = useMemo(() => allChargesVariables(filter), [filter]);
  const loaded = useChargesQuery(variables, attempt);
  const shownVariables = loaded?.variables;

  const list = useRef<ChargesListHandle | null>(null);
  const setList = useCallback(
    (handle: ChargesListHandle | null): void => {
      list.current = handle;
      onListHandle?.(handle);
    },
    [onListHandle],
  );

  // When those rows were fetched a while ago, the list loads them again: all the rows it has, not
  // only its first window. A new store (another user or business scope) has just fetched them.
  const environment = useRelayEnvironment();
  useEffect(() => {
    if (!shownVariables) {
      return;
    }
    const { name } = getRequest(allChargesQuery).params;
    if (!wasSentRecently(name, shownVariables)) {
      noteFetched(name, shownVariables);
      list.current?.refetch();
    }
  }, [environment, shownVariables]);

  if (!loaded) {
    return <AccounterBarSpinner className="self-center" />;
  }
  return (
    <div className="relative">
      <LoadingOverlay visible={loaded.variables !== variables} blur={1} />
      <ChargesList query={loaded.data} onHandle={setList} {...listProps} />
    </div>
  );
}
