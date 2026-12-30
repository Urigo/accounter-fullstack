import { Suspense, useContext, useEffect, useRef, useState, type ReactElement } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import type { RowSelectionState } from '@tanstack/react-table';
import {
  ChargesFilters,
  useChargesFilter,
} from '../../components/charges/charges-filters/index.js';
import { PageLayout } from '../../components/layout/page-layout.js';
import { AccounterBarSpinner } from '../../components/ui/accounter-spinner.js';
import type { ChargeFilter } from '../../gql/graphql.js';
import { isObjectEmpty } from '../../helpers/form.js';
import { useHeightVariable } from '../../hooks/use-height-variable.js';
import { t } from '../../i18n/index.js';
import { FiltersContext } from '../../providers/filters-context.js';
import { RelayProvider } from '../relay-provider.js';
import {
  ExpandAllButton,
  FilteredCharges,
  ListError,
  preloadFilteredCharges,
} from './filtered-charges.js';

/**
 * Starts the screen's query before the screen renders, for the route loader. The screen reads the
 * same query with the same variables, so it joins this request instead of sending its own.
 */
export function preloadAllCharges(filter: Partial<ChargeFilter>): void {
  preloadFilteredCharges(filter);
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

  // The filters and the list's actions sit above the list, so the footer bar has nothing to show.
  useEffect(() => {
    setFiltersContext(null);
  }, [setFiltersContext]);

  return (
    <PageLayout title={t('All Charges')} description={t('Manage charges')}>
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
            <ExpandAllButton
              isAllOpened={isAllOpened}
              onToggle={(): void => setIsAllOpened(i => !i)}
            />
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
          <span>{t('Please apply filters')}</span>
        )}
      </div>
    </PageLayout>
  );
};

const noPage = (): void => undefined;
