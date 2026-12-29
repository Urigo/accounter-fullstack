import type { ReactElement } from 'react';
import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from 'recharts';
import { formatTimelessDate, type TimelessDateString } from '../../../helpers/dates.js';
import { t } from '../../../i18n/index.js';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../../ui/chart.js';
import { ChartFigure, TooltipRow } from './chart-parts.js';
import type { BillPayment, PaymentTimes } from './client-billing.js';

const PAID = { key: 'paid', label: t('Paid'), color: 'var(--hc-meadow-borage)' };
const WAITING = { key: 'waiting', label: t('Not paid yet'), color: 'var(--hc-meadow-honey)' };

const inDays = (days: number): string =>
  days === 1 ? t('1 day') : t('{count} days', { count: days });

function finding({ medianDays, waiting, longestWait }: PaymentTimes): string {
  const waits =
    longestWait === null
      ? null
      : waiting === 1
        ? t('1 not paid yet, for {days}', { days: inDays(longestWait) })
        : t('{count} not paid yet, the oldest for {days}', {
            count: waiting,
            days: inDays(longestWait),
          });
  const usual =
    medianDays === null
      ? null
      : medianDays <= 0
        ? t('Usually paid by the day it is billed')
        : t('Usually paid after {days}', { days: inDays(medianDays) });
  return [usual, waits].filter(Boolean).join(' · ');
}

const dateOf = (date: string): string => formatTimelessDate(date as TimelessDateString);

/** How many days each of the client's latest bills took to be paid, or has waited so far. */
export function ClientPaymentTimesChart({ times }: { times: PaymentTimes }): ReactElement {
  const legend = [PAID, WAITING].filter(({ key }) =>
    times.bills.some(bill => (bill.paidOn ? 'paid' : 'waiting') === key),
  );
  return (
    <ChartFigure
      testId="client-payment-times-chart"
      finding={finding(times)}
      note={t(
        "From the first invoice or proforma of each charge to its last payment. A payment that is not matched to its charge doesn't count.",
      )}
      legend={legend}
    >
      <ChartContainer config={{}} className="aspect-auto h-64 w-full" dir="ltr">
        <BarChart accessibilityLayer data={times.bills} margin={{ top: 10, right: 10, left: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis
            // Two bills can share a date; the id keeps them apart.
            dataKey="id"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickFormatter={(_, index) => dateOf(times.bills[index]?.billedOn ?? '')}
          />
          <YAxis tickLine={false} axisLine={false} width={48} allowDecimals={false} />
          <ReferenceLine y={0} stroke="var(--hc-border-emphasis)" />
          {times.medianDays !== null && (
            <ReferenceLine
              y={times.medianDays}
              stroke="var(--hc-text-secondary)"
              strokeDasharray="3 3"
            />
          )}
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) =>
                  t('Billed on {date}', {
                    date: dateOf((payload[0]?.payload as BillPayment | undefined)?.billedOn ?? ''),
                  })
                }
                formatter={(value, name, item) => {
                  const bill = item.payload as BillPayment;
                  const { color } = name === 'paid' ? PAID : WAITING;
                  return (
                    <TooltipRow
                      color={color}
                      label={
                        bill.paidOn
                          ? t('Paid on {date}', { date: dateOf(bill.paidOn) })
                          : WAITING.label
                      }
                      value={inDays(Number(value))}
                    />
                  );
                }}
              />
            }
          />
          {[PAID, WAITING].map(({ key, color }) => (
            <Bar
              key={key}
              name={key}
              // Stacked, so each bill has one bar, in the color of its state
              stackId="bills"
              dataKey={(bill: BillPayment) =>
                (bill.paidOn ? 'paid' : 'waiting') === key ? bill.days : null
              }
              fill={color}
              maxBarSize={24}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ChartContainer>
    </ChartFigure>
  );
}
