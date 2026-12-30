import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { PanelTopClose, PanelTopOpen } from 'lucide-react';
import type { FallbackProps } from 'react-error-boundary';
import { fetchQuery, graphql, useRelayEnvironment } from 'react-relay';
import { createOperationDescriptor, getRequest, type Disposable } from 'relay-runtime';
import type { RowSelectionState } from '@tanstack/react-table';
import type {
  FilteredChargesQuery,
  FilteredChargesQuery$data,
  FilteredChargesQuery$variables,
} from '../__generated__/FilteredChargesQuery.graphql.js';
import { Tooltip } from '../../components/common/tooltip.js';
import { AccounterBarSpinner } from '../../components/ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../components/ui/alert.js';
import { Button } from '../../components/ui/button.js';
import { LoadingOverlay } from '../../components/ui/overlay.js';
import type { ChargeFilter } from '../../gql/graphql.js';
import { t } from '../../i18n/index.js';
import { getRelayEnvironment } from '../environment.js';
import { noteFetched, wasSentRecently } from '../network.js';
import { prefetchSectionQuery } from '../section-query.js';
import { CHARGES_WINDOW_SIZE, ChargesList, type ChargesListHandle } from './charges-list.js';

/**
 * The charges of a filter, as a list that loads more as it is scrolled: the All Charges screen's
 * list, and the Charges tab of the business and tax category pages. The two share the query, so a
 * filter one of them loaded shows at once in the other.
 */

export const filteredChargesQuery = graphql`
  query FilteredChargesQuery($filters: ChargeFilter, $first: Int!) {
    ...ChargesList_query @arguments(filters: $filters, first: $first)
  }
`;

/** The query variables for a filter. A route loader and the list must build the same ones. */
export function filteredChargesVariables(
  filter: Partial<ChargeFilter>,
): FilteredChargesQuery$variables {
  return { filters: filter, first: CHARGES_WINDOW_SIZE };
}

/** How long a preloaded result is kept for a screen that has not mounted yet. */
const PRELOAD_HOLD_MS = 30_000;

/**
 * Starts the list's query before the list renders, for a route loader. The list reads the same
 * query with the same variables, so it joins this request instead of sending its own.
 */
export function preloadFilteredCharges(filter: Partial<ChargeFilter>): void {
  const environment = getRelayEnvironment();
  const variables = filteredChargesVariables(filter);
  const operation = createOperationDescriptor(getRequest(filteredChargesQuery), variables);
  // Keeps the result in the store until the screen holds it itself.
  const hold = environment.retain(operation);
  setTimeout(() => hold.dispose(), PRELOAD_HOLD_MS);
  fetchQuery<FilteredChargesQuery>(environment, filteredChargesQuery, variables, {
    fetchPolicy: 'network-only',
  }).subscribe({
    // The screen reports a failure when it reads the query.
    error: () => undefined,
  });
}

/**
 * Fetches a filter's first window for a list about to show it, when it was not fetched a moment ago
 * (see `prefetchSectionQuery`). The list reads it from the store and sends nothing.
 */
export function prefetchFilteredCharges(filter: Partial<ChargeFilter>): Promise<void> | null {
  return prefetchSectionQuery<FilteredChargesQuery>(
    filteredChargesQuery,
    filteredChargesVariables(filter),
  );
}

/** The button that expands every charge of the list, or collapses them all. */
export function ExpandAllButton({
  isAllOpened,
  onToggle,
}: {
  isAllOpened: boolean;
  onToggle: () => void;
}): ReactElement {
  const label = isAllOpened ? t('Collapse all charges') : t('Expand all charges');
  return (
    <Tooltip content={label} asChild>
      <Button
        variant="outline"
        size="icon"
        aria-label={label}
        aria-pressed={isAllOpened}
        onClick={onToggle}
      >
        {isAllOpened ? <PanelTopClose className="size-4" /> : <PanelTopOpen className="size-4" />}
      </Button>
    </Tooltip>
  );
}

export function ListError({ resetErrorBoundary }: FallbackProps): ReactElement {
  return (
    <Alert variant="destructive">
      <AlertTitle>{t('The charges could not be loaded')}</AlertTitle>
      <AlertDescription>
        <Button variant="outline" size="sm" onClick={resetErrorBoundary}>
          {t('Try again')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export type FilteredChargesProps = {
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
  variables: FilteredChargesQuery$variables;
  data: FilteredChargesQuery$data;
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
  variables: FilteredChargesQuery$variables,
  attempt: number,
): LoadedCharges | null {
  const environment = useRelayEnvironment();
  const [loaded, setLoaded] = useState<LoadedCharges | null>(() => {
    // Rows the store already has (a filter shown earlier) show on the first render.
    const operation = createOperationDescriptor(getRequest(filteredChargesQuery), variables);
    return environment.check(operation).status === 'available'
      ? {
          variables,
          data: environment.lookup(operation.fragment).data as FilteredChargesQuery$data,
        }
      : null;
  });
  const [error, setError] = useState<Error | null>(null);

  // Keeps the shown rows in the store while they are on screen.
  const shownHold = useRef<Disposable | null>(null);
  useEffect(() => () => shownHold.current?.dispose(), []);

  useEffect(() => {
    const operation = createOperationDescriptor(getRequest(filteredChargesQuery), variables);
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
                data: environment.lookup(operation.fragment).data as FilteredChargesQuery$data,
              },
        ),
      );
    };
    const subscription = fetchQuery<FilteredChargesQuery>(
      environment,
      filteredChargesQuery,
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

export function FilteredCharges({
  filter,
  attempt,
  onListHandle,
  ...listProps
}: FilteredChargesProps): ReactElement {
  const variables = useMemo(() => filteredChargesVariables(filter), [filter]);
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
    if (!wasSentRecently(filteredChargesQuery, shownVariables)) {
      noteFetched(filteredChargesQuery, shownVariables);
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
