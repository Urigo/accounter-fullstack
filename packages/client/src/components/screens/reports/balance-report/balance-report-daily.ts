import { useMemo } from 'react';
import { graphql } from 'react-relay';
import type {
  BalanceReportDailyQuery,
  BalanceReportFilters,
} from '../../../../relay/__generated__/BalanceReportDailyQuery.graphql.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../../relay/section-query.js';

const query = graphql`
  query BalanceReportDailyQuery($filters: BalanceReportFilters!) {
    balanceReport(filters: $filters) {
      dailyBankBalances {
        date
        bankBalance {
          total {
            raw
          }
          accounts {
            account {
              id
            }
            total {
              raw
            }
          }
        }
      }
    }
  }
`;

/** What the bank accounts held at the end of a day, in USD, by account id. */
export type DailyBalance = { date: string; total: number; held: ReadonlyMap<string, number> };

/** The length of the periods has no part in the days: one read serves all of them. */
const withoutPeriod = ({ period: _, ...filters }: BalanceReportFilters): BalanceReportFilters =>
  filters;

/** Reads the days when the pointer nears the option that shows them. */
export function prefetchDailyBalances(filters: BalanceReportFilters): void {
  if (filters.ownerId) {
    void prefetchSectionQuery<BalanceReportDailyQuery>(query, { filters: withoutPeriod(filters) });
  }
}

/**
 * The bank balance of each day of the report. For a component that exists only while the days are
 * shown: what a prefetch has read by the time it mounts is used as it is.
 */
export function useDailyBalances(filters: BalanceReportFilters): {
  /** Null until they are in. */
  days: DailyBalance[] | null;
  failed: boolean;
  retry: () => Promise<void>;
} {
  const [{ data, fetching, error }, retry] = useSectionQuery<BalanceReportDailyQuery>(
    query,
    { filters: withoutPeriod(filters) },
    { pause: !filters.ownerId, quiet: true },
  );
  const days = data?.balanceReport.dailyBankBalances;
  return {
    days: useMemo(
      () =>
        days?.map(({ date, bankBalance: { total, accounts } }) => ({
          date,
          total: total.raw,
          held: new Map(accounts.map(balance => [balance.account.id, balance.total.raw])),
        })) ?? null,
      [days],
    ),
    failed: !!error && !fetching,
    retry,
  };
}
