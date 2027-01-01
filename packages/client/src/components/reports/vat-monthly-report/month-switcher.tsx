import { useCallback, type ReactElement } from 'react';
import type { VatReportFilter } from '../../../relay/__generated__/VatMonthlyReportQuery.graphql.js';
import { MonthSwitcher as CommonMonthSwitcher } from '../../common/month-switcher.js';
import { vatReportHref, vatReportMonth } from './utils.js';

/** The previous and next month of the report, each fetched once the pointer reaches its button. */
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
  const filterOf = useCallback(
    (month: string): VatReportFilter => ({
      ...filter,
      monthDate: `${month}-01` as VatReportFilter['monthDate'],
    }),
    [filter],
  );
  const prefetch = useCallback(
    (month: string) => {
      const next = filterOf(month);
      if (next.financialEntityId) {
        prefetchReport(next);
      }
    },
    [filterOf, prefetchReport],
  );
  return (
    <CommonMonthSwitcher
      month={vatReportMonth(filter.monthDate)}
      hrefOf={month => vatReportHref(filterOf(month), adminBusinessId)}
      prefetch={prefetch}
    />
  );
}
