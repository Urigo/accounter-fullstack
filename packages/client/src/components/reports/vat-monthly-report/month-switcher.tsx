import { useCallback, type ReactElement } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { formatMonthYear } from '../../../helpers/dates.js';
import { t } from '../../../i18n/index.js';
import type { VatReportFilter } from '../../../relay/__generated__/VatMonthlyReportQuery.graphql.js';
import { Button } from '../../ui/button.js';
import { shiftVatReportMonth, vatReportHref, vatReportMonth } from './utils.js';

/**
 * The previous and next month, one click each. The pointer reaching a button fetches that month's
 * report, so it usually shows without a wait.
 */
export function MonthSwitcher({
  filter,
  adminBusinessId,
  prefetchReport,
}: {
  filter: VatReportFilter;
  adminBusinessId: string | undefined;
  /** Starts the report of another month, for the pointer heading to its button. */
  prefetchReport: (filter: VatReportFilter) => void;
}): ReactElement {
  const month = vatReportMonth(filter.monthDate);
  const neighbour = useCallback(
    (by: number): VatReportFilter => ({
      ...filter,
      monthDate: `${shiftVatReportMonth(month, by)}-01` as VatReportFilter['monthDate'],
    }),
    [filter, month],
  );
  const prefetch = useCallback(
    (by: number) => {
      const next = neighbour(by);
      if (next.financialEntityId) {
        prefetchReport(next);
      }
    },
    [neighbour, prefetchReport],
  );
  const [year, monthNumber] = month.split('-').map(Number);
  return (
    <div className="flex items-center gap-1">
      <Button
        asChild
        variant="outline"
        size="icon"
        className="size-7.5"
        aria-label={t('Previous month')}
      >
        <Link
          to={vatReportHref(neighbour(-1), adminBusinessId)}
          onPointerEnter={() => prefetch(-1)}
          onFocus={() => prefetch(-1)}
        >
          <ChevronLeft className="size-5 rtl:rotate-180" />
        </Link>
      </Button>
      <span className="min-w-32 text-center text-sm font-medium">
        {formatMonthYear(new Date(year, monthNumber - 1, 1), 'long')}
      </span>
      <Button
        asChild
        variant="outline"
        size="icon"
        className="size-7.5"
        aria-label={t('Next month')}
      >
        <Link
          to={vatReportHref(neighbour(1), adminBusinessId)}
          onPointerEnter={() => prefetch(1)}
          onFocus={() => prefetch(1)}
        >
          <ChevronRight className="size-5 rtl:rotate-180" />
        </Link>
      </Button>
    </div>
  );
}
