import { useMemo, type ReactElement } from 'react';
import { CartesianGrid, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from 'recharts';
import type { Currency } from '../../gql/graphql.js';
import { getCurrencyFormatter } from '../../helpers/currency.js';
import {
  formatMonthYear,
  formatTimelessDate,
  type TimelessDateString,
} from '../../helpers/dates.js';
import { t } from '../../i18n/index.js';
import { ChartFigure, TooltipRow } from '../business/charts/chart-parts.js';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../ui/chart.js';
import { formatSecurityDecimal } from './security-executions-table.js';
import type { PriceHistory, PricePoint } from './security-price-points.js';

const PRICE = { key: 'price', label: t('Price'), color: 'var(--hc-meadow-borage)', dash: '' };
const BOUGHT = {
  key: 'bought',
  label: t('Bought'),
  color: 'var(--hc-meadow-clover)',
  shape: 'up',
} as const;
const SOLD = {
  key: 'sold',
  label: t('Sold'),
  color: 'var(--hc-meadow-heather)',
  shape: 'down',
} as const;
const COST = {
  key: 'cost',
  label: t('Cost per unit held'),
  color: 'var(--hc-text-secondary)',
  dash: '4 3',
};

/** A buy points up and a sale points down, so the two differ in more than color. */
function TradeMark({
  cx,
  cy,
  value,
  side,
}: {
  cx?: number;
  cy?: number;
  value?: unknown;
  side: 'bought' | 'sold';
}): ReactElement {
  if (cx === undefined || cy === undefined || value == null) {
    return <g />;
  }
  const tip = side === 'bought' ? -7 : 7;
  return (
    <path
      d={`M${cx} ${cy + tip} L${cx + 7} ${cy - tip} L${cx - 7} ${cy - tip} Z`}
      fill={side === 'bought' ? BOUGHT.color : SOLD.color}
      stroke="var(--hc-bg-surface)"
      strokeWidth={2}
    />
  );
}

interface Props {
  history: PriceHistory;
  /** What a unit still held cost, in the prices' currency; null when it is not known */
  costPerUnit: number | null;
}

/** The security's price over time, with the buys and sales on it and what the held units cost. */
export function SecurityPriceChart({ history, costPerUnit }: Props): ReactElement {
  const { points, hasPrices } = history;
  const price = useMemo(
    () => getCurrencyFormatter(history.currency as Currency),
    [history.currency],
  );
  const has = (key: 'bought' | 'sold'): boolean => points.some(point => point[key] !== undefined);
  const legend = [
    ...(hasPrices ? [PRICE] : []),
    ...(has('bought') ? [BOUGHT] : []),
    ...(has('sold') ? [SOLD] : []),
    ...(costPerUnit === null ? [] : [COST]),
  ];

  return (
    <ChartFigure
      testId="security-price-chart"
      note={
        hasPrices
          ? t(
              'Price per unit. A trade is marked at what a unit was traded for, before commissions.',
            )
          : t('No market prices are stored for this security, so only its trades are shown.')
      }
      legend={legend}
    >
      <ChartContainer config={{}} className="aspect-auto h-72 w-full" dir="ltr">
        <ComposedChart accessibilityLayer data={points} margin={{ top: 10, right: 10, left: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="time"
            type="number"
            scale="time"
            domain={['dataMin', 'dataMax']}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={48}
            tickFormatter={time => formatMonthYear(new Date(Number(time)), 'compact')}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={72}
            // The movement matters here, not the distance from zero.
            domain={['auto', 'auto']}
            tickFormatter={value => price.format(Number(value))}
          />
          {costPerUnit !== null && (
            <ReferenceLine
              y={costPerUnit}
              // A cost far from today's price still shows.
              ifOverflow="extendDomain"
              stroke={COST.color}
              strokeDasharray={COST.dash}
            />
          )}
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => {
                  const date = (payload[0]?.payload as PricePoint | undefined)?.date;
                  return date ? formatTimelessDate(date as TimelessDateString) : '';
                }}
                formatter={(value, name, item) => {
                  const point = item.payload as PricePoint;
                  const amount = price.format(Number(value));
                  if (name === 'bought' || name === 'sold') {
                    const units = formatSecurityDecimal(
                      (name === 'bought' ? point.boughtUnits : point.soldUnits) ?? 0,
                    );
                    const { color, label, shape } = name === 'bought' ? BOUGHT : SOLD;
                    return (
                      <TooltipRow
                        color={color}
                        shape={shape}
                        label={label}
                        value={`${units} × ${amount}`}
                      />
                    );
                  }
                  return (
                    <TooltipRow
                      color={PRICE.color}
                      dash={PRICE.dash}
                      label={PRICE.label}
                      value={amount}
                    />
                  );
                }}
              />
            }
          />
          <Line
            dataKey="price"
            stroke={PRICE.color}
            strokeWidth={2}
            // A trade on a day with no price does not break the line.
            connectNulls
            dot={points.filter(point => point.price !== undefined).length === 1 && { r: 4 }}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
          {(['bought', 'sold'] as const).map(side => (
            <Line
              key={side}
              dataKey={side}
              stroke="none"
              dot={({ key, cx, cy, value }) => (
                <TradeMark key={key} cx={cx} cy={cy} value={value} side={side} />
              )}
              activeDot={false}
              isAnimationActive={false}
            />
          ))}
        </ComposedChart>
      </ChartContainer>
    </ChartFigure>
  );
}
