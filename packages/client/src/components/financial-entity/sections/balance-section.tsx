import { useContext, useMemo, type ReactElement } from 'react';
import { Fullscreen } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { UserContext } from '@/providers/user-provider.js';
import { BusinessExtendedInfo } from '../../business-ledger/business-extended-info.js';
import { EntityYearFilter } from '../entity-year-filter.js';
import { useEntityYear, type EntityYear } from '../use-entity-year.js';

interface Props {
  /** Any financial entity: a business or a tax category */
  entityId: string;
  /** Where the full-screen button leads: the entity's own ledger summary */
  fullscreenHref: string;
  /** The year shown when the URL has no `?year=`: a calendar year, or `'all'` for the full history */
  defaultYear: EntityYear;
}

/**
 * The running balance of the entity, for a year or for all years. The year lives in the URL, and a
 * change of it is a search-only navigation (the screen's loader is not rerun), so the table
 * refetches itself through its own query variables.
 */
export function BalanceSection({ entityId, fullscreenHref, defaultYear }: Props): ReactElement {
  const { userContext } = useContext(UserContext);
  const activeReadScope = userContext?.context.activeReadScope;

  const { year, setYear, range } = useEntityYear(defaultYear);

  const filter = useMemo(
    () => ({
      // Every business the user reads as, not just the first: a narrower owner filter would hide
      // the other scoped businesses' records. With no scope the filter is omitted (RLS still applies).
      ownerIds: activeReadScope?.length ? activeReadScope : undefined,
      fromDate: range?.fromDate,
      toDate: range?.toDate,
    }),
    [activeReadScope, range],
  );

  return (
    <Card>
      <CardHeader className="flex w-full flex-row items-center justify-between space-y-0">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Balance</CardTitle>
            <CardDescription>
              {year === 'all' ? 'Balance overview of all years' : `Balance overview of ${year}`}
            </CardDescription>
          </div>
        </div>
        <div className="flex items-end gap-2">
          <EntityYearFilter year={year} onChange={setYear} />
          <Link to={fullscreenHref}>
            <Button variant="outline" size="icon">
              <Fullscreen />
            </Button>
          </Link>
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
