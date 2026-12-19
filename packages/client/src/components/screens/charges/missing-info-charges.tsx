import { useContext, useEffect, useState, type ReactElement } from 'react';
import { PanelTopClose, PanelTopOpen } from 'lucide-react';
import { useQuery } from 'urql';
import { ChargesTable } from '@/components/charges/charges-table.js';
import { MissingInfoChargesDocument } from '../../../gql/graphql.js';
import { isObjectEmpty } from '../../../helpers/form.js';
import { useStableValue } from '../../../hooks/use-stable-value.js';
import { useUrlPage } from '../../../hooks/use-url-page.js';
import { t } from '../../../i18n/index.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import { ChargesFilters, useChargesFilter } from '../../charges/charges-filters/index.js';
import { Tooltip } from '../../common/index.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import { LoadingOverlay } from '../../ui/overlay.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query MissingInfoCharges($page: Int, $limit: Int, $filters: ChargeFilter) {
    chargesWithMissingRequiredInfo(page: $page, limit: $limit, filters: $filters) {
      nodes {
        id
        ...ChargeForChargesTableFields
      }
      pageInfo {
        totalPages
      }
    }
  }
`;

export const MissingInfoCharges = (): ReactElement => {
  const { setFiltersContext } = useContext(FiltersContext);
  const [isAllOpened, setIsAllOpened] = useState<boolean>(false);
  const [activePage, setActivePage] = useUrlPage();
  const [filter, setFilter] = useChargesFilter();

  // Unlike All Charges, filters here are optional: the unfiltered list of
  // charges with missing info loads on mount.
  const [{ data, fetching }] = useQuery({
    query: MissingInfoChargesDocument,
    variables: {
      filters: isObjectEmpty(filter) ? undefined : filter,
      page: activePage,
      limit: 100,
    },
  });

  // urql returns a fresh `data` object on every (re)fetch. Keep a stable,
  // deeply-equal reference for the charge nodes so the table and its rows only
  // re-render when the data actually changed — avoiding the "blink" when a
  // refetch returns identical results.
  const chargeNodes = useStableValue(data?.chargesWithMissingRequiredInfo?.nodes);

  // Only the page count is consumed from the query result here. Depend on it
  // directly (instead of the whole `data`/`fetching`) so the filters bar isn't
  // rebuilt on every background refetch.
  const totalPages = data?.chargesWithMissingRequiredInfo?.pageInfo.totalPages;

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-x-5">
        <ChargesFilters
          filter={filter}
          setFilter={setFilter}
          activePage={activePage}
          setPage={setActivePage}
          totalPages={totalPages}
          withDefaultDateRange={false}
        />
        <Tooltip content={t('Expand all accounts')}>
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
      </div>,
    );
  }, [
    totalPages,
    filter,
    activePage,
    isAllOpened,
    setFiltersContext,
    setActivePage,
    setFilter,
    setIsAllOpened,
  ]);

  return (
    <PageLayout
      title={t('Missing Info Charges')}
      description={t('Review charges with missing required details')}
    >
      {fetching && !data ? (
        <AccounterBarSpinner className="self-center" />
      ) : (
        // Keep the current table mounted while a filter/page change refetches,
        // but overlay a spinner so it's clear the charges are being reloaded
        // (the stale rows stay visible underneath instead of blinking away).
        <div className="relative">
          <LoadingOverlay visible={fetching} blur={1} />
          <ChargesTable data={chargeNodes ?? []} isAllOpened={isAllOpened} />
        </div>
      )}
    </PageLayout>
  );
};
