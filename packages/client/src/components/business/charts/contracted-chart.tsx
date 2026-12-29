import { useMemo, type ReactElement } from 'react';
import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from 'recharts';
import type { Currency } from '../../../gql/graphql.js';
import { getCurrencyFormatter } from '../../../helpers/currency.js';
import { t } from '../../../i18n/index.js';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../../ui/chart.js';
import { ChartFigure, isolated, monthLabel, TooltipRow } from './chart-parts.js';
import type { ContractedComparison } from './client-billing.js';

interface Props {
  comparison: ContractedComparison;
  /** `YYYY-MM` of the current month: what comes after it is not due yet */
  currentMonth: string;
}

/** What the client's contracts say to bill each month beside what was invoiced. */
export function ClientContractedChart({ comparison, currentMonth }: Props): ReactElement {
  const currency = comparison.currency as Currency;
  const amount = useMemo(() => getCurrencyFormatter(currency), [currency]);
  const compactAmount = useMemo(
    () => getCurrencyFormatter(currency, { notation: 'compact', maximumFractionDigits: 1 }),
    [currency],
  );
  const series = [
    { key: 'contracted', label: t('Contracted'), color: 'var(--hc-meadow-honey)' },
    { key: 'invoiced', label: t('Invoiced'), color: 'var(--hc-meadow-borage)' },
  ];
  const hasFuture = comparison.months.at(-1)!.key > currentMonth;

  return (
    <ChartFigure
      testId="client-contracted-chart"
      finding={t('Last 12 months: {contracted} contracted, {invoiced} invoiced', {
        contracted: isolated(amount.format(comparison.contractedToDate)),
        invoiced: isolated(amount.format(comparison.invoicedToDate)),
      })}
      note={t(
        'Before VAT, by the month the document is dated. A month of a monthly contract is billed at the start of the next one.',
      )}
      legend={series}
    >
      <ChartContainer config={{}} className="aspect-auto h-64 w-full" dir="ltr">
        <BarChart
          accessibilityLayer
          data={comparison.months}
          barGap={2}
          margin={{ top: 20, right: 10, left: 0 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="key"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickFormatter={key => monthLabel(String(key), 'compact')}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={64}
            tickFormatter={value => compactAmount.format(Number(value))}
          />
          <ReferenceLine y={0} stroke="var(--hc-border-emphasis)" />
          {hasFuture && (
            <ReferenceLine
              x={currentMonth}
              stroke="var(--hc-text-secondary)"
              strokeDasharray="3 3"
              label={{ value: t('This month'), position: 'top', fontSize: 12 }}
            />
          )}
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) =>
                  monthLabel(String(payload[0]?.payload?.key), 'long')
                }
                formatter={(value, name) => {
                  const item = series.find(({ key }) => key === name);
                  return (
                    item && (
                      <TooltipRow
                        color={item.color}
                        label={item.label}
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
              dataKey={key}
              fill={color}
              maxBarSize={18}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ChartContainer>
    </ChartFigure>
  );
}
