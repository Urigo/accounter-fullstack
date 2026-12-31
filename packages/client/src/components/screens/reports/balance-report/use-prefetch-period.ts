import { useCallback, useEffect, useRef } from 'react';
import type { TimelessDateString } from '../../../../helpers/dates.js';
import type { BalanceReportFilters } from '../../../../relay/__generated__/BalanceReportQuery.graphql.js';
import { prefetchPeriodDetails } from './balance-report-details.js';

/** How long the pointer rests on a period before its details are fetched. */
const AIM_REST_MS = 80;

/**
 * Returns what the charts and the table call with the period under the pointer (null when it
 * leaves): a period the pointer rests on has its details fetched, so it opens with them.
 */
export function usePrefetchPeriod(
  periods:
    | readonly { key: string; fromDate: TimelessDateString; toDate: TimelessDateString }[]
    | undefined,
  filters: BalanceReportFilters,
): (key: string | null) => void {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const aimed = useRef<string | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  return useCallback(
    (key: string | null) => {
      if (key === aimed.current) {
        return;
      }
      aimed.current = key;
      clearTimeout(timer.current);
      const period = periods?.find(candidate => candidate.key === key);
      if (period) {
        const { fromDate, toDate } = period;
        timer.current = setTimeout(
          () => prefetchPeriodDetails({ ...filters, fromDate, toDate }),
          AIM_REST_MS,
        );
      }
    },
    [periods, filters],
  );
}
