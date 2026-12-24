import { useContext, useEffect, useState, type ReactElement } from 'react';
import { format, sub } from 'date-fns';
import { useQuery } from 'urql';
import {
  MonthlyIncomeExpenseChartDocument,
  type IncomeExpenseChartFilters,
} from '../../../gql/graphql.js';
import { formatMonthYear } from '../../../helpers/dates.js';
import { currencyCodeToSymbol, type TimelessDateString } from '../../../helpers/index.js';
import { useUrlQuery } from '../../../hooks/use-url-query.js';
import { t } from '../../../i18n/index.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { ChartFilter } from './chart-filter.js';
import { Chart } from './chart.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query MonthlyIncomeExpenseChart($filters: IncomeExpenseChartFilters!) {
    incomeExpenseChart(filters: $filters) {
      fromDate
      toDate
      currency
      ...MonthlyIncomeExpenseChartInfo
    }
  }
`;

const defaultToDate = format(sub(new Date(), { months: 2 }), 'yyyy-MM-dd') as TimelessDateString; // past month
const defaultFromDate = format(
  sub(new Date(), { years: 1, months: 1 }),
  'yyyy-MM-dd',
) as TimelessDateString; // past year

export const MonthlyIncomeExpenseChart = (): ReactElement => {
  const { setFiltersContext } = useContext(FiltersContext);
  const { get } = useUrlQuery();
  const [filter, setFilter] = useState<IncomeExpenseChartFilters>(
    get('MonthlyIncomeExpenseChartFilters')
      ? (JSON.parse(
          decodeURIComponent(get('MonthlyIncomeExpenseChartFilters') as string),
        ) as IncomeExpenseChartFilters)
      : {
          fromDate: defaultFromDate,
          toDate: defaultToDate,
        },
  );

  const [{ data, fetching, error }] = useQuery({
    query: MonthlyIncomeExpenseChartDocument,
    variables: {
      filters: filter,
    },
  });

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-2">
        <ChartFilter filter={{ ...filter }} setFilter={setFilter} />
      </div>,
    );
  }, [data, filter, fetching, setFiltersContext, error]);

  const description = data?.incomeExpenseChart
    ? t('Total Income and Expense, currency {currency}, {from} - {to}', {
        currency: currencyCodeToSymbol(data.incomeExpenseChart.currency),
        from: formatMonthYear(new Date(data.incomeExpenseChart.fromDate), 'compact'),
        to: formatMonthYear(new Date(data.incomeExpenseChart.toDate), 'compact'),
      })
    : t('Total Income and Expense per Month');

  return (
    <PageLayout
      title={t('Monthly Income / Expense Chart')}
      description={`${description} · ${t('without transfers between own accounts')}`}
    >
      {fetching || !data ? (
        <AccounterBarSpinner className="self-center" />
      ) : (
        <Chart data={data.incomeExpenseChart} />
      )}
    </PageLayout>
  );
};
