import { useMemo, type ReactElement } from 'react';
import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from 'recharts';
import { MonthlyIncomeExpenseChartInfoFragmentDoc } from '../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../gql/index.js';
import { formatStringifyAmount } from '../../../helpers/index.js';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '../../ui/chart.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment MonthlyIncomeExpenseChartInfo on IncomeExpenseChart {
    monthlyData {
      income {
        formatted
        raw
      }
      expense {
        formatted
        raw
      }
      balance {
        formatted
        raw
      }
      date
    }
  }
`;

export const chartConfig = {
  income: { label: 'Income', color: 'var(--hc-meadow-clover)' },
  expense: { label: 'Expense', color: 'var(--hc-meadow-propolis)' },
  monthBalance: { label: 'Month Balance', color: 'var(--hc-meadow-borage)' },
  cumulativeBalance: { label: 'Cumulative Balance', color: 'var(--hc-meadow-bluebell)' },
} satisfies ChartConfig;

/** The order the bars are drawn in; the legend and the tooltip list them in it too */
const SERIES = Object.keys(chartConfig);
const seriesOrder = (item: { dataKey?: unknown }): number => SERIES.indexOf(String(item.dataKey));

export type MonthRow = {
  /** `YYYY-MM` */
  month: string;
  income: number;
  /** Drawn below zero, under the month's income */
  expense: number;
  monthBalance: number;
  cumulativeBalance: number;
};

export function toMonthRows(
  monthlyData: readonly {
    date: string;
    income: { raw: number };
    expense: { raw: number };
    balance: { raw: number };
  }[],
): MonthRow[] {
  return monthlyData.map(month => ({
    month: month.date.substring(0, 7),
    income: month.income.raw,
    expense: -month.expense.raw,
    monthBalance: month.income.raw - month.expense.raw,
    cumulativeBalance: month.balance.raw,
  }));
}

interface Props {
  data: FragmentType<typeof MonthlyIncomeExpenseChartInfoFragmentDoc>;
}

/**
 * Three bars a month: income and expense stacked on one bar, above and below zero; the month's
 * balance; and the balance carried over from the months before.
 */
export function Chart({ data }: Props): ReactElement {
  const { monthlyData } = getFragmentData(MonthlyIncomeExpenseChartInfoFragmentDoc, data);
  const rows = useMemo(() => toMonthRows(monthlyData), [monthlyData]);

  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-72 w-full">
      <BarChart
        accessibilityLayer
        data={rows}
        // Stacks a negative value below zero, so expense hangs under income instead of on top of it
        stackOffset="sign"
        margin={{ top: 10, right: 10, left: 0 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={56}
          tickFormatter={value => formatStringifyAmount(Number(value), 0)}
        />
        <ReferenceLine y={0} stroke="var(--border)" />
        <ChartTooltip
          itemSorter={seriesOrder}
          content={
            <ChartTooltipContent
              formatter={(value, name) => (
                <div className="flex w-full justify-between gap-4">
                  <span className="text-muted-foreground">
                    {chartConfig[name as keyof typeof chartConfig]?.label ?? name}
                  </span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatStringifyAmount(Number(value), 2)}
                  </span>
                </div>
              )}
            />
          }
        />
        <ChartLegend itemSorter={seriesOrder} content={<ChartLegendContent />} />
        <Bar dataKey="income" stackId="flow" fill="var(--color-income)" isAnimationActive={false} />
        <Bar
          dataKey="expense"
          stackId="flow"
          fill="var(--color-expense)"
          isAnimationActive={false}
        />
        <Bar
          dataKey="monthBalance"
          fill="var(--color-monthBalance)"
          radius={3}
          isAnimationActive={false}
        />
        <Bar
          dataKey="cumulativeBalance"
          fill="var(--color-cumulativeBalance)"
          radius={3}
          isAnimationActive={false}
        />
      </BarChart>
    </ChartContainer>
  );
}
