import { useMemo, useState, type ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
} from 'recharts';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type { BalanceChart_report$key } from '../../../../relay/__generated__/BalanceChart_report.graphql.js';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../../../ui/chart.js';
import type { YearBefore } from './balance-report-year-before.js';
import {
  CHARTS_SYNC_ID,
  compactUsd,
  SERIES,
  SERIES_KEYS,
  SeriesMark,
  usd,
  type SeriesKey,
} from './series.js';
import { usePeriodPointer } from './use-period-pointer.js';
import { balancePeriodLabel, type BalanceReportPeriodLength } from './utils.js';

/** What this chart draws, in the order of its legend. The bank balance has a chart of its own. */
const FLOW_SERIES: readonly SeriesKey[] = SERIES_KEYS.filter(series => series !== 'bankBalance');

/** A bar of the year before is keyed by its series and this. */
const BEFORE = 'Before';
const seriesOf = (dataKey: unknown): SeriesKey => String(dataKey).replace(BEFORE, '') as SeriesKey;
const seriesOrder = ({ dataKey }: { dataKey?: unknown }): number =>
  2 * FLOW_SERIES.indexOf(seriesOf(dataKey)) + (String(dataKey).endsWith(BEFORE) ? 1 : 0);

type Props = {
  report: BalanceChart_report$key;
  period: BalanceReportPeriodLength;
  /** The same periods a year earlier, drawn lighter beside each. */
  yearBefore: YearBefore | null;
  /**
   * The period whose details are open below; the others step back. Not beside the year before,
   * whose bars are the light ones then.
   */
  openPeriod: string | null;
  onSelectPeriod: (key: string) => void;
  /** The period under the pointer, or null when it leaves. */
  onAimPeriod: (key: string | null) => void;
};

/**
 * Money in above the line and out below it, on one bar a period, with the period's net as a line
 * over them. The running net starts hidden. Everything is in USD, on one axis.
 */
export function BalanceChart({
  report,
  period,
  yearBefore,
  openPeriod,
  onSelectPeriod,
  onAimPeriod,
}: Props): ReactElement {
  const { periods } = useFragment(
    graphql`
      fragment BalanceChart_report on BalanceReport {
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
            transactionsCount
          }
          cumulativeNet {
            raw
          }
        }
      }
    `,
    report,
  );
  const [hidden, setHidden] = useState<ReadonlySet<SeriesKey>>(new Set(['cumulativeNet']));
  const rows = useMemo(
    () =>
      periods.map(({ key, totals, cumulativeNet }) => ({
        key,
        income: totals.income.raw,
        expense: totals.expense.raw,
        net: totals.net.raw,
        cumulativeNet: cumulativeNet.raw,
        incomeBefore: yearBefore?.periods.get(key)?.income,
        expenseBefore: yearBefore?.periods.get(key)?.expense,
      })),
    [periods, yearBefore],
  );
  const toggle = (series: SeriesKey): void => {
    const next = new Set(hidden);
    if (!next.delete(series)) {
      next.add(series);
    }
    setHidden(next);
  };

  const pointer = usePeriodPointer({ periods, onSelectPeriod, onAimPeriod });

  const bars = (['income', 'expense'] as const).filter(series => !hidden.has(series));
  const lines = (['net', 'cumulativeNet'] as const).filter(series => !hidden.has(series));

  return (
    <figure className="space-y-3">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="font-medium">{t('Money in and out')}</span>
        <span role="group" aria-label={t('Shown in the chart')} className="flex flex-wrap gap-2">
          {FLOW_SERIES.map(series => (
            <button
              key={series}
              type="button"
              aria-pressed={!hidden.has(series)}
              onClick={() => toggle(series)}
              className={cn(
                'inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                hidden.has(series) && 'text-muted-foreground line-through opacity-60',
              )}
            >
              <SeriesMark series={series} />
              {SERIES[series].label}
            </button>
          ))}
        </span>
      </figcaption>
      <ChartContainer config={SERIES} className="aspect-auto h-80 w-full" dir="ltr">
        <ComposedChart
          accessibilityLayer
          syncId={CHARTS_SYNC_ID}
          data={rows}
          // Stacks a negative value below zero, so expense hangs under income instead of on top.
          stackOffset="sign"
          margin={{ top: 10, right: 10, left: 0 }}
          className="cursor-pointer"
          {...pointer}
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="key"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickFormatter={key => balancePeriodLabel(String(key), period, 'compact')}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={64}
            tickFormatter={value => compactUsd.format(Number(value))}
          />
          <ReferenceLine y={0} stroke="var(--border)" />
          <ChartTooltip
            itemSorter={seriesOrder}
            content={
              <ChartTooltipContent
                labelFormatter={key => balancePeriodLabel(String(key), period, 'long')}
                formatter={(value, name) => (
                  <div className="flex w-full items-center gap-2">
                    <SeriesMark series={seriesOf(name)} />
                    <span className="text-muted-foreground">
                      {String(name).endsWith(BEFORE)
                        ? t('{figure}, the year before', { figure: SERIES[seriesOf(name)].label })
                        : SERIES[seriesOf(name)].label}
                    </span>
                    <span className="ms-auto ps-4 font-mono font-medium tabular-nums">
                      {usd.format(Number(value))}
                    </span>
                  </div>
                )}
              />
            }
          />
          {yearBefore &&
            bars.map(series => (
              <Bar
                key={`${series}${BEFORE}`}
                dataKey={`${series}${BEFORE}`}
                stackId="before"
                fill={`var(--color-${series})`}
                fillOpacity={0.3}
                maxBarSize={48}
                radius={4}
                isAnimationActive={false}
              />
            ))}
          {bars.map(series => (
            <Bar
              key={series}
              dataKey={series}
              stackId="flow"
              fill={`var(--color-${series})`}
              maxBarSize={48}
              radius={4}
              isAnimationActive={false}
            >
              {rows.map(({ key }) => (
                <Cell
                  key={key}
                  fillOpacity={openPeriod && openPeriod !== key && !yearBefore ? 0.35 : 1}
                />
              ))}
            </Bar>
          ))}
          {lines.map(series => (
            <Line
              key={series}
              dataKey={series}
              stroke={`var(--color-${series})`}
              strokeWidth={2}
              strokeDasharray={series === 'cumulativeNet' ? '5 4' : undefined}
              dot={{ r: 3, fill: `var(--color-${series})`, strokeWidth: 0 }}
              activeDot={{ r: 5 }}
              isAnimationActive={false}
            />
          ))}
        </ComposedChart>
      </ChartContainer>
    </figure>
  );
}
