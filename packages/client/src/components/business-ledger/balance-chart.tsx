import { useContext, useMemo, type ReactElement } from 'react';
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from 'recharts';
import { Currency } from '../../gql/graphql.js';
import { getCurrencyFormatter } from '../../helpers/currency.js';
import { formatTimelessDateString } from '../../helpers/dates.js';
import { ltr, t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import { UserContext } from '../../providers/user-context.js';
import { balancePeriodLabel } from '../screens/reports/balance-report/utils.js';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '../ui/chart.js';
import { balancePeriods } from './balance-periods.js';

const SERIES = {
  credit: { label: t('Credit'), color: 'var(--hc-meadow-borage)' },
  debit: { label: t('Debit'), color: 'var(--hc-meadow-honey)' },
  balance: { label: t('Balance'), color: 'var(--hc-text-primary)' },
} satisfies ChartConfig;
type SeriesKey = keyof typeof SERIES;

/** The series' mark: a block for a bar, a stroke for the line. */
function SeriesMark({ series }: { series: SeriesKey }): ReactElement {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block shrink-0 rounded-sm',
        series === 'balance' ? 'h-0.5 w-3.5' : 'size-2.5',
      )}
      style={{ backgroundColor: SERIES[series].color }}
    />
  );
}

/** What the last balance means, in words that hold for a past year as well as for today. */
function balanceInWords(balance: number, format: (amount: number) => string): string {
  if (balance === 0) {
    return t('Settled: nothing is owed either way');
  }
  return balance > 0
    ? t('{amount} owed to them', { amount: format(balance) })
    : t('{amount} owed to us', { amount: format(-balance) });
}

interface Props {
  /** The business's ledger movements, in the local currency: credit positive, debit negative */
  movements: Parameters<typeof balancePeriods>[0]['movements'];
  /** Null when it is not known: the chart then has bars only */
  openingBalance: number | null;
  fromDate?: string | null;
  toDate?: string | null;
}

/**
 * What a business charged and was paid over time, and what is left open: credit above the line,
 * debit below it, and the balance as a line on the same axis.
 *
 * Credit is their invoices to us and their payments; debit is our payments and our invoices to
 * them. A ledger movement does not say which of the two it is, and a business can be both a
 * supplier and a client, so the bars keep the names of the sides and the caption explains them.
 */
export function BusinessBalanceChart({
  movements,
  openingBalance,
  fromDate,
  toDate,
}: Props): ReactElement | null {
  const { userContext } = useContext(UserContext);
  const currency = (userContext?.context.defaultLocalCurrency ?? Currency.Ils) as Currency;
  const amount = useMemo(() => getCurrencyFormatter(currency), [currency]);
  const compactAmount = useMemo(
    () => getCurrencyFormatter(currency, { notation: 'compact', maximumFractionDigits: 1 }),
    [currency],
  );
  const { length, periods } = useMemo(
    () =>
      balancePeriods({
        movements,
        openingBalance,
        fromDate,
        toDate,
        today: formatTimelessDateString(new Date()),
      }),
    [movements, openingBalance, fromDate, toDate],
  );

  const lastBalance = periods.at(-1)?.balance ?? null;
  if (periods.length === 0 || (movements.length === 0 && !lastBalance)) {
    return null;
  }
  const series: SeriesKey[] =
    lastBalance === null ? ['credit', 'debit'] : ['credit', 'debit', 'balance'];

  return (
    <figure className="space-y-3" data-testid="business-balance-chart">
      <figcaption className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          {lastBalance !== null && (
            <span className="text-lg font-semibold" data-testid="business-balance-in-words">
              {balanceInWords(lastBalance, value => ltr(amount.format(value)))}
            </span>
          )}
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {series.map(key => (
              <li key={key} className="inline-flex items-center gap-2">
                <SeriesMark series={key} />
                {SERIES[key].label}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-muted-foreground">
          {t(
            'Credit is what they invoiced us or paid us. Debit is what we paid them or invoiced them.',
          )}
        </p>
      </figcaption>
      <ChartContainer config={SERIES} className="aspect-auto h-64 w-full" dir="ltr">
        <ComposedChart
          accessibilityLayer
          data={periods}
          // Debit is negative: it hangs below zero instead of stacking on the credit.
          stackOffset="sign"
          margin={{ top: 10, right: 10, left: 0 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="key"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickFormatter={key => balancePeriodLabel(String(key), length, 'compact')}
          />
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
                labelFormatter={(_, payload) =>
                  balancePeriodLabel(String(payload[0]?.payload?.key), length, 'long')
                }
                formatter={(value, name) => (
                  <div className="flex w-full items-center gap-2">
                    <SeriesMark series={name as SeriesKey} />
                    <span className="text-muted-foreground">{SERIES[name as SeriesKey].label}</span>
                    <span className="ms-auto ps-4 font-mono font-medium tabular-nums">
                      <bdi dir="ltr">
                        {amount.format(name === 'debit' ? Math.abs(Number(value)) : Number(value))}
                      </bdi>
                    </span>
                  </div>
                )}
              />
            }
          />
          {(['credit', 'debit'] as const).map(key => (
            <Bar
              key={key}
              dataKey={key}
              stackId="movements"
              fill={`var(--color-${key})`}
              maxBarSize={24}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          ))}
          {lastBalance !== null && (
            <Line
              dataKey="balance"
              stroke="var(--color-balance)"
              strokeWidth={2}
              // One period has no line to draw, only its point.
              dot={periods.length === 1 ? { r: 4, fill: 'var(--color-balance)' } : false}
              activeDot={{ r: 5 }}
              isAnimationActive={false}
            />
          )}
        </ComposedChart>
      </ChartContainer>
    </figure>
  );
}
