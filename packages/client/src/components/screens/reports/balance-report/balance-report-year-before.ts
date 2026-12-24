import { useMemo } from 'react';
import { graphql } from 'react-relay';
import { yearBefore, type TimelessDateString } from '../../../../helpers/dates.js';
import type {
  BalanceReportFilters,
  BalanceReportYearBeforeQuery,
} from '../../../../relay/__generated__/BalanceReportYearBeforeQuery.graphql.js';
import type { breakdown_report$key } from '../../../../relay/__generated__/breakdown_report.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';

const query = graphql`
  query BalanceReportYearBeforeQuery($filters: BalanceReportFilters!) {
    balanceReport(filters: $filters) {
      periods {
        key
        totals {
          income {
            raw
          }
          expense {
            raw
          }
          net {
            raw
          }
        }
      }
      total {
        income {
          raw
        }
        expense {
          raw
        }
        net {
          raw
        }
      }
      ...breakdown_report
    }
  }
`;

export type Figures = Record<'income' | 'expense' | 'net', number>;

/** The same days a year earlier, with each figure under the key of the period it is compared to. */
export type YearBefore = {
  total: Figures;
  periods: ReadonlyMap<string, Figures>;
  report: breakdown_report$key;
};

type RawFigures = Record<keyof Figures, { readonly raw: number }>;
const figures = ({ income, expense, net }: RawFigures): Figures => ({
  income: income.raw,
  expense: expense.raw,
  net: net.raw,
});

/** The last day of the same range a year earlier: a month's last day stays its last day. */
export function lastDayYearBefore(date: string): TimelessDateString {
  const [year, month, day] = date.split('-').map(Number);
  const lastDay = (ofYear: number) => new Date(Date.UTC(ofYear, month, 0)).getUTCDate();
  if (day !== lastDay(year)) {
    return yearBefore(date);
  }
  return `${date.slice(0, 7).replace(String(year), String(year - 1))}-${lastDay(year - 1)}` as TimelessDateString;
}

const moveKey = (key: string, years: number): string =>
  `${Number(key.slice(0, 4)) + years}${key.slice(4)}`;
/** `2025-07` → `2026-07`; the same for a quarter, a half or a year. */
export const yearAfterKey = (key: string): string => moveKey(key, 1);
export const yearBeforeKey = (key: string): string => moveKey(key, -1);

/** Reads the same report a year earlier, once it is asked for. Null until it is in. */
export function useYearBefore(filters: BalanceReportFilters, enabled: boolean): YearBefore | null {
  const [{ data }] = useSectionQuery<BalanceReportYearBeforeQuery>(
    query,
    {
      filters: {
        ...filters,
        fromDate: yearBefore(filters.fromDate),
        toDate: lastDayYearBefore(filters.toDate),
      },
    },
    { pause: !enabled || !filters.ownerId },
  );
  const report = enabled ? data?.balanceReport : undefined;
  return useMemo(
    () =>
      report
        ? {
            total: figures(report.total),
            periods: new Map(
              report.periods.map(({ key, totals }) => [yearAfterKey(key), figures(totals)]),
            ),
            report,
          }
        : null,
    [report],
  );
}
