import { useMemo, type ReactElement } from 'react';
import { Fullscreen } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { encodeFilters } from '@/router/routes.js';
import { t } from '../../../i18n/index.js';
import {
  BusinessExtendedInfo,
  prefetchBusinessExtendedInfo,
} from '../../business-ledger/business-extended-info.js';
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

/** Fetches the section for a year range (null for all years) before it opens. */
export function prefetchBalanceSection(
  entityId: string,
  ownerIds: string[] | undefined,
  range: EntityYearRange | null,
): Promise<void> | null {
  return prefetchBusinessExtendedInfo(entityId, balanceFilter(ownerIds, range));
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
}

/**
 * The running balance of the entity, for a year or for all years. The year lives in the URL, and a
 * change of it is a search-only navigation (the screen's loader is not rerun), so the table
 * refetches itself through its own query variables.
 *
 * A year shows that year's movements only: the running balance starts at zero, with no opening
 * balance. The Ledger tab matches a record by its invoice date OR its value date, while the balance
 * uses the invoice date only, so the two can differ for records at a year boundary.
 */
export function BalanceSection({
  entityId,
  fullscreenHref,
  defaultYear,
  minYear,
  maxYear,
}: Props): ReactElement {
  const ownerIds = useOwnerScopeIds();

  const { year, setYear, range, ...bounds } = useEntityYear(defaultYear, { minYear, maxYear });

  const filter = useMemo(() => balanceFilter(ownerIds, range), [ownerIds, range]);

  return (
    <Card>
      <CardHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-y-2 space-y-0">
        <div>
          <CardTitle>{t('Balance')}</CardTitle>
          <CardDescription>
            {year === 'all'
              ? t('Balance overview of all years')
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
          <Button asChild variant="outline" size="icon">
            <Link
              to={getFullscreenHref(fullscreenHref, range)}
              aria-label={t('Open full-screen ledger')}
            >
              <Fullscreen />
            </Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="rounded-md border">
          <BusinessExtendedInfo businessID={entityId} filter={filter} />
        </div>
      </CardContent>
    </Card>
  );
}
