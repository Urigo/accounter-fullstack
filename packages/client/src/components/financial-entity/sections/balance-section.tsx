import { useMemo, type ReactElement } from 'react';
import { Fullscreen } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { encodeFilters } from '@/router/routes.js';
import { t } from '../../../i18n/index.js';
import {
  BusinessExtendedInfo,
  prefetchBusinessExtendedInfo,
} from '../../business-ledger/business-extended-info.js';
import { Tooltip } from '../../common/tooltip.js';
import { EntityYearFilter } from '../entity-year-filter.js';
import { useEntityYear, type EntityYear, type EntityYearRange } from '../use-entity-year.js';
import { useOwnerScopeIds } from '../use-owner-scope-ids.js';

/** The search param the full-screen ledger reads its filter from */
const LEDGER_FILTERS_PARAM = 'ledgerRecordsFilters';

/** The full-screen ledger summary, opened on the same year, or on all years for no range */
function getFullscreenHref(path: string, range: EntityYearRange | null): string {
  const filters = encodeFilters(range && { ...range });
  if (!filters) {
    return path;
  }
  return `${path}?${new URLSearchParams({ [LEDGER_FILTERS_PARAM]: filters })}`;
}

/** The table's filter for the year range (null for all years). Its prefetch builds the same one. */
function balanceFilter(ownerIds: string[] | undefined, range: EntityYearRange | null) {
  return { ownerIds, fromDate: range?.fromDate, toDate: range?.toDate };
}

/** An opening balance belongs to one business's books: with several in scope there is none. */
function withOpeningBalance(ownerIds: string[] | undefined): boolean {
  return ownerIds?.length === 1;
}

/** Fetches the section for a year range (null for all years) before it opens. */
export function prefetchBalanceSection(
  entityId: string,
  ownerIds: string[] | undefined,
  range: EntityYearRange | null,
): Promise<void> | null {
  return prefetchBusinessExtendedInfo(
    entityId,
    balanceFilter(ownerIds, range),
    withOpeningBalance(ownerIds),
  );
}

interface Props {
  /** Any financial entity: a business or a tax category */
  entityId: string;
  /**
   * The path of the entity's full-screen ledger summary. The section adds the selected year to it,
   * so the summary doesn't load the entity's whole history.
   */
  fullscreenHref: string;
  /** The year shown when the URL has no `?year=`: a calendar year, or `'all'` for the full history */
  defaultYear: EntityYear;
  /** The first year the filter offers, instead of the year the business started using Accounter */
  minYear?: number;
  /** The last year the filter offers, instead of the current year */
  maxYear?: number;
  /** Draws the movements over time above the table; for a business, not for a tax category */
  showChart?: boolean;
}

/**
 * The running balance of the entity, for a year or for all years. The year lives in the URL, and a
 * change of it is a search-only navigation (the screen's loader is not rerun), so the table
 * refetches itself through its own query variables.
 *
 * A year shows that year's movements after the account's opening balance: the running balance
 * starts from it. With several businesses in scope there is no opening balance, and it starts at
 * zero. The Ledger tab matches a record by its invoice date OR its value date, while the balance
 * uses the invoice date only, so the two can differ for records at a year boundary.
 */
export function BalanceSection({
  entityId,
  fullscreenHref,
  defaultYear,
  minYear,
  maxYear,
  showChart,
}: Props): ReactElement {
  const ownerIds = useOwnerScopeIds();

  const { year, setYear, range, ...bounds } = useEntityYear(defaultYear, { minYear, maxYear });

  const filter = useMemo(() => balanceFilter(ownerIds, range), [ownerIds, range]);
  const withOpening = withOpeningBalance(ownerIds);

  return (
    <Card>
      <CardHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-y-2 space-y-0">
        <div>
          <CardTitle>{t('Balance')}</CardTitle>
          <CardDescription>
            {year === 'all'
              ? t('Balance overview of all years')
              : withOpening
                ? t('Movements in {year}, after the opening balance', { year })
                : t('Movements in {year} (opening balance not included)', { year })}
          </CardDescription>
        </div>
        <div className="flex items-end gap-2">
          <EntityYearFilter
            year={year}
            onChange={setYear}
            minYear={bounds.minYear}
            maxYear={bounds.maxYear}
          />
          {/* One focusable link styled as a button: a <button> inside an <a> is invalid HTML */}
          <Tooltip asChild content={t('Open full-screen ledger')}>
            <Button asChild variant="outline" size="icon">
              <Link
                to={getFullscreenHref(fullscreenHref, range)}
                aria-label={t('Open full-screen ledger')}
              >
                <Fullscreen />
              </Link>
            </Button>
          </Tooltip>
        </div>
      </CardHeader>
      <CardContent>
        <div className="rounded-md border">
          <BusinessExtendedInfo
            businessID={entityId}
            filter={filter}
            showOpeningBalance={withOpening}
            showChart={showChart}
          />
        </div>
      </CardContent>
    </Card>
  );
}
