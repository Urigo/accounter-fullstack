import { useMemo, type ReactElement } from 'react';
import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from 'recharts';
import type { Currency } from '../../../gql/graphql.js';
import { getCurrencyFormatter } from '../../../helpers/currency.js';
import { t } from '../../../i18n/index.js';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../../ui/chart.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { ChartFigure, SeriesMark, TooltipRow } from './chart-parts.js';
import { breakDownByCategory, type ChargedLines } from './ledger-totals.js';

/** In this order neighbours stay apart for color-blind readers; what is left over is gray. */
const CATEGORY_COLORS = [
  'var(--hc-meadow-borage)',
  'var(--hc-meadow-clover)',
  'var(--hc-meadow-heather)',
  'var(--hc-meadow-honey)',
  'var(--hc-meadow-bluebell)',
  'var(--hc-text-secondary)',
];

interface Props {
  charged: ChargedLines;
  currency: Currency;
}

/** Each year's charges by tax category: a bar a year, and the same figures as a table. */
export function BusinessCategoriesChart({ charged, currency }: Props): ReactElement | null {
  const amount = useMemo(() => getCurrencyFormatter(currency), [currency]);
  const compactAmount = useMemo(
    () => getCurrencyFormatter(currency, { notation: 'compact', maximumFractionDigits: 1 }),
    [currency],
  );
  const { categories, years } = useMemo(() => breakDownByCategory(charged.lines), [charged]);
  if (years.length === 0) {
    return null;
  }

  const series = categories.map(({ id, name }, index) => ({
    key: id,
    label: name ?? t('Other categories'),
    color: CATEGORY_COLORS[index],
  }));

  return (
    <ChartFigure
      testId="business-categories-chart"
      note={
        charged.chargedBy === 'THEM'
          ? t(
              'What they charged us each year, by the tax category it was booked to. VAT is included.',
            )
          : t(
              'What we charged them each year, by the tax category it was booked to. VAT is included.',
            )
      }
      legend={series}
    >
      <ChartContainer config={{}} className="aspect-auto h-64 w-full" dir="ltr">
        <BarChart
          accessibilityLayer
          data={years}
          // A category that was mostly refunded in a year hangs below zero.
          stackOffset="sign"
          margin={{ top: 10, right: 10, left: 0 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis dataKey="year" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={64}
            tickFormatter={value => compactAmount.format(Number(value))}
          />
          <ReferenceLine y={0} stroke="var(--hc-border-emphasis)" />
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => String(payload[0]?.payload?.year)}
                formatter={(value, name) => {
                  const category = series.find(({ key }) => key === name);
                  return (
                    category && (
                      <TooltipRow
                        color={category.color}
                        label={category.label}
                        value={amount.format(Number(value))}
                      />
                    )
                  );
                }}
              />
            }
          />
          {series.map(({ key, color }) => (
            <Bar
              key={key}
              name={key}
              dataKey={row => row.amounts[key]}
              stackId="categories"
              fill={color}
              // The gap that separates one segment from the next
              stroke="var(--hc-bg-surface)"
              strokeWidth={1}
              maxBarSize={48}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ChartContainer>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Tax category')}</TableHead>
              {years.map(({ year }) => (
                <TableHead key={year} className="text-end rtl:text-start">
                  {year}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {series.map(({ key, label, color }) => (
              <TableRow key={key}>
                <TableCell>
                  <span className="inline-flex items-center gap-2">
                    <SeriesMark color={color} />
                    {label}
                  </span>
                </TableCell>
                {years.map(({ year, amounts }) => (
                  <TableCell key={year} className="text-end rtl:text-start tabular-nums">
                    {amounts[key] ? <bdi>{amount.format(amounts[key])}</bdi> : '—'}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            {series.length > 1 && (
              <TableRow className="font-medium">
                <TableCell>{t('Total')}</TableCell>
                {years.map(({ year, total }) => (
                  <TableCell key={year} className="text-end rtl:text-start tabular-nums">
                    <bdi>{amount.format(total)}</bdi>
                  </TableCell>
                ))}
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </ChartFigure>
  );
}
