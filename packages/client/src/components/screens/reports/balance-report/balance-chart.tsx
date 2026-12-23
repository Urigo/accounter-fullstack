import { useMemo, useRef, useState, type ReactElement } from 'react';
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
import { compactUsd, SERIES, SERIES_KEYS, SeriesMark, usd, type SeriesKey } from './series.js';
import { balancePeriodLabel, type BalanceReportPeriodLength } from './utils.js';

const seriesOrder = (item: { dataKey?: unknown }): number =>
  SERIES_KEYS.indexOf(item.dataKey as SeriesKey);

type Props = {
  report: BalanceChart_report$key;
  period: BalanceReportPeriodLength;
  /** The period whose details are open below; the others step back. */
  openPeriod: string | null;
  onSelectPeriod: (key: string) => void;
  /** The period under the pointer, or null when it leaves. */
  onAimPeriod: (key: string | null) => void;
};

/**
 * Money in above the line and out below it, on one bar a period, with the period's net and what the
 * bank accounts held at its end as lines over them. The running net starts hidden: it takes the
 * balance's place only where no bank reports one. Everything is in USD, on one axis.
 */
export function BalanceChart({
  report,
  period,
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
          bankBalance {
            total {
              raw
            }
          }
        }
      }
    `,
    report,
  );
  const hasBankBalance = periods.some(({ bankBalance }) => bankBalance);
  const seriesKeys = SERIES_KEYS.filter(series => series !== 'bankBalance' || hasBankBalance);
  // Null until a series is switched on or off: what starts hidden depends on the report shown.
  const [chosen, setChosen] = useState<ReadonlySet<SeriesKey> | null>(null);
  const hidden = chosen ?? new Set<SeriesKey>(hasBankBalance ? ['cumulativeNet'] : []);
  const rows = useMemo(
    () =>
      periods.map(({ key, totals, cumulativeNet, bankBalance }) => ({
        key,
        income: totals.income.raw,
        expense: totals.expense.raw,
        net: totals.net.raw,
        cumulativeNet: cumulativeNet.raw,
        bankBalance: bankBalance?.total.raw ?? null,
      })),
    [periods],
  );
  const toggle = (series: SeriesKey): void => {
    const next = new Set(hidden);
    if (!next.delete(series)) {
      next.add(series);
    }
    setChosen(next);
  };

  const pointed = useRef<string | null>(null);
  const aim = (key: string | null): void => {
    pointed.current = key;
    onAimPeriod(key);
  };
  // The chart works out which period the pointer is on in the next frame. A tap moves the pointer
  // and clicks within one frame, so the click has to wait for it, or it gets the previous period.
  const selectPointed = (): void => {
    const period = periods.find(({ key }) => key === pointed.current);
    // A period with nothing in it has no details to open.
    if (period && period.totals.transactionsCount > 0) {
      onSelectPeriod(period.key);
    }
  };

  const bars = (['income', 'expense'] as const).filter(series => !hidden.has(series));
  const lines = (['net', 'bankBalance', 'cumulativeNet'] as const).filter(
    series => seriesKeys.includes(series) && !hidden.has(series),
  );

  return (
    <div className="space-y-3">
      <div role="group" aria-label={t('Shown in the chart')} className="flex flex-wrap gap-2">
        {seriesKeys.map(series => (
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
      </div>
      <ChartContainer config={SERIES} className="aspect-auto h-80 w-full" dir="ltr">
        <ComposedChart
          accessibilityLayer
          data={rows}
          // Stacks a negative value below zero, so expense hangs under income instead of on top.
          stackOffset="sign"
          margin={{ top: 10, right: 10, left: 0 }}
          className="cursor-pointer"
          onClick={() => requestAnimationFrame(selectPointed)}
          onMouseMove={({ activeLabel }) => aim(activeLabel == null ? null : String(activeLabel))}
          onMouseLeave={() => aim(null)}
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
                    <SeriesMark series={name as SeriesKey} />
                    <span className="text-muted-foreground">{SERIES[name as SeriesKey].label}</span>
                    <span className="ms-auto ps-4 font-mono font-medium tabular-nums">
                      {usd.format(Number(value))}
                    </span>
                  </div>
                )}
              />
            }
          />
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
                <Cell key={key} fillOpacity={openPeriod && openPeriod !== key ? 0.35 : 1} />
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
    </div>
  );
}
