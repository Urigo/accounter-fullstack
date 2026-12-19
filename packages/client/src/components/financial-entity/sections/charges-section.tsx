import { Suspense, useContext, useMemo, useState, type ReactElement } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { Link } from 'react-router-dom';
import type { RowSelectionState } from '@tanstack/react-table';
import { AccounterBarSpinner } from '@/components/ui/accounter-spinner.js';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { ChargeSortByField, type ChargeFilter } from '@/gql/graphql.js';
import { UserContext } from '@/providers/user-provider.js';
import { RelayProvider } from '@/relay/environment.js';
import { ROUTES } from '@/router/routes.js';
import { t } from '../../../i18n/index.js';
import {
  ExpandAllButton,
  FilteredCharges,
  ListError,
  prefetchFilteredCharges,
} from '../../../relay/all-charges/filtered-charges.js';

interface Props {
  /** Any financial entity: a business or a tax category */
  entityId: string;
  description: string;
}

/** The filter of the tab, and of its "Open in All Charges" link. */
export function entityChargesFilter(
  entityId: string,
  adminBusinessId: string | undefined,
): ChargeFilter {
  return {
    byBusinesses: [entityId],
    byOwners: adminBusinessId ? [adminBusinessId] : undefined,
    sortBy: { field: ChargeSortByField.Date, asc: false },
  };
}

/** Fetches the tab's first window of charges before it opens. */
export function prefetchEntityChargesSection(
  entityId: string,
  adminBusinessId: string | undefined,
): Promise<void> | null {
  return prefetchFilteredCharges(entityChargesFilter(entityId, adminBusinessId));
}

/**
 * The charges that reference the entity (on the charge or in its ledger), newest first. It is the
 * All Charges list (`relay/all-charges`), filtered to the entity: it loads more as it is scrolled,
 * its rows expand into the charge's details, and a selection can be merged or exported. The two
 * share their query, so the link to All Charges opens on what the tab has loaded.
 */
export function EntityChargesSection({ entityId, description }: Props): ReactElement {
  const { userContext } = useContext(UserContext);
  const adminBusinessId = userContext?.context.adminBusinessId;
  const filter = useMemo(
    () => entityChargesFilter(entityId, adminBusinessId),
    [adminBusinessId, entityId],
  );

  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [isAllOpened, setIsAllOpened] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [listActions, setListActions] = useState<HTMLElement | null>(null);

  return (
    <RelayProvider>
      <Card>
        <CardHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-y-2 space-y-0">
          <div>
            <CardTitle>{t('Charges')}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {/* The list puts its charges count and CSV download here. */}
            <div ref={setListActions} className="contents" />
            <Button asChild variant="outline" size="sm">
              <Link to={ROUTES.CHARGES.ALL(filter)}>{t('Open in All Charges')}</Link>
            </Button>
            <ExpandAllButton
              isAllOpened={isAllOpened}
              onToggle={(): void => setIsAllOpened(opened => !opened)}
            />
          </div>
        </CardHeader>
        <CardContent>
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
        </CardContent>
      </Card>
    </RelayProvider>
  );
}
