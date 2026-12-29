import { useMemo, type ReactElement } from 'react';
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import type { Currency } from '../../../gql/graphql.js';
import { getCurrencyFormatter } from '../../../helpers/currency.js';
import { formatTimelessDateString } from '../../../helpers/dates.js';
import { dateLocale, t } from '../../../i18n/index.js';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../../ui/chart.js';
import { ChartFigure, isolated, TooltipRow } from './chart-parts.js';
import { compareYears, type ChargedLines, type YearComparison } from './ledger-totals.js';

/** The latest year stands out; the ones before it fade, and each has a dash of its own. */
const YEAR_STYLES = [
  { color: 'var(--hc-meadow-borage)', dash: '', width: 3 },
  { color: 'color-mix(in oklab, var(--hc-meadow-borage) 75%, var(--hc-bg-surface))', dash: '7 3' },
  { color: 'color-mix(in oklab, var(--hc-meadow-borage) 60%, var(--hc-bg-surface))', dash: '3 3' },
  { color: 'color-mix(in oklab, var(--hc-meadow-borage) 60%, var(--hc-bg-surface))', dash: '1 3' },
];

const monthName = (month: number, style: 'long' | 'short'): string =>
  new Date(2025, month, 1).toLocaleString(dateLocale, { month: style });

function finding(
  { latest, previous, isPartial }: YearComparison,
  format: (amount: number) => string,
): string {
  const values = {
    amount: format(latest.total),
    year: latest.year,
    previousAmount: format(previous?.total ?? 0),
    previousYear: previous?.year ?? '',
  };
  if (!previous) {
    return isPartial ? t('{amount} so far in {year}', values) : t('{amount} in {year}', values);
  }
  return isPartial
    ? t('{amount} so far in {year}, {previousAmount} by the same day of {previousYear}', values)
    : t('{amount} in {year}, {previousAmount} in {previousYear}', values);
}

interface Props {
  charged: ChargedLines;
  currency: Currency;
  /** `YYYY-MM-DD`; today when left out */
  today?: string;
}

/** The charges of the latest years, each added up through its months. */
export function BusinessYearlyChart({ charged, currency, today }: Props): ReactElement | null {
  const amount = useMemo(() => getCurrencyFormatter(currency), [currency]);
  const compactAmount = useMemo(
    () => getCurrencyFormatter(currency, { notation: 'compact', maximumFractionDigits: 1 }),
    [currency],
  );
  const comparison = useMemo(
    () => compareYears(charged.lines, today ?? formatTimelessDateString(new Date())),
    [charged, today],
  );
  if (!comparison) {
    return null;
  }

  const series = comparison.years.map((year, index) => ({
    key: String(year),
    label: String(year),
    ...YEAR_STYLES[index],
  }));

  return (
    <ChartFigure
      testId="business-yearly-chart"
      finding={finding(comparison, value => isolated(amount.format(value)))}
      note={
        charged.chargedBy === 'THEM'
          ? t('What they charged us, added up from January of each year. VAT is included.')
          : t('What we charged them, added up from January of each year. VAT is included.')
      }
      legend={series}
    >
      <ChartContainer config={{}} className="aspect-auto h-64 w-full" dir="ltr">
        <LineChart
          accessibilityLayer
          data={comparison.months}
          margin={{ top: 10, right: 10, left: 0 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="month"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickFormatter={month => monthName(Number(month), 'short')}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={64}
            tickFormatter={value => compactAmount.format(Number(value))}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) =>
                  monthName(Number(payload[0]?.payload?.month), 'long')
                }
                formatter={(value, name) => {
                  const year = series.find(({ key }) => key === String(name));
                  return (
                    year && (
                      <TooltipRow
                        color={year.color}
                        dash={year.dash}
                        label={year.label}
                        value={amount.format(Number(value))}
                      />
                    )
                  );
                }}
              />
            }
          />
          {series.map(({ key, color, dash, width }, index) => (
            <Line
              key={key}
              name={key}
              dataKey={row => row.totals[comparison.years[index]]}
              stroke={color}
              strokeDasharray={dash}
              strokeWidth={width ?? 2}
              // January alone has no line to draw, only its point.
              dot={comparison.months[1].totals[comparison.years[index]] === null && { r: 4 }}
              activeDot={{ r: 5 }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ChartContainer>
    </ChartFigure>
  );
}
