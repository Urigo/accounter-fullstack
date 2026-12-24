import { useMemo, type ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  XAxis,
  YAxis,
} from 'recharts';
import { formatTimelessDate, type TimelessDateString } from '../../../../helpers/dates.js';
import { t } from '../../../../i18n/index.js';
import type { BalanceReportFilters } from '../../../../relay/__generated__/BalanceReportQuery.graphql.js';
import type { bankAccountsChart_report$key } from '../../../../relay/__generated__/bankAccountsChart_report.graphql.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Button } from '../../../ui/button.js';
import { ChartContainer, ChartTooltip } from '../../../ui/chart.js';
import {
  prefetchDailyBalances,
  useDailyBalances,
  type DailyBalance,
} from './balance-report-daily.js';
import {
  AccountMark,
  CHARTS_SYNC_ID,
  compactUsd,
  SERIES,
  SeriesMark,
  usd,
  type BankAccount,
} from './series.js';
import { usePeriodPointer } from './use-period-pointer.js';
import { balancePeriodLabel, type BalanceReportPeriodLength } from './utils.js';

/** A bar of the chart, or a day of it. */
type Row = { key: string; total: number | null; held: ReadonlyMap<string, number> };

type Props = {
  report: bankAccountsChart_report$key;
  filters: BalanceReportFilters;
  bankAccounts: readonly BankAccount[];
  period: BalanceReportPeriodLength;
  /** Every day of the report, not only the end of each period. */
  daily: boolean;
  onDailyChange: (daily: boolean) => void;
  /** The period whose details are open below; the others step back. */
  openPeriod: string | null;
  onSelectPeriod: (key: string) => void;
  onAimPeriod: (key: string | null) => void;
};

/**
 * The bank balance at each period's end, split into the accounts that hold it: one bar a period,
 * the accounts stacked in it, and a line for all of them together, which an overdrawn account pulls
 * below the top of the bar. Or the same for every day, as steps: a balance stands until the bank
 * reports the next one.
 */
export function BankAccountsChart({
  report,
  filters,
  bankAccounts,
  period,
  daily,
  onDailyChange,
  openPeriod,
  onSelectPeriod,
  onAimPeriod,
}: Props): ReactElement {
  const { periods } = useFragment(
    graphql`
      fragment bankAccountsChart_report on BalanceReport {
        periods {
          key
          fromDate
          toDate
          totals {
            transactionsCount
          }
          bankBalance {
            total {
              raw
            }
            accounts {
              account {
                id
              }
              total {
                raw
              }
            }
          }
        }
      }
    `,
    report,
  );
  const rows = useMemo(
    () =>
      periods.map(({ key, bankBalance }): Row => ({
        key,
        total: bankBalance?.total.raw ?? null,
        held: new Map(bankBalance?.accounts.map(({ account, total }) => [account.id, total.raw])),
      })),
    [periods],
  );

  return (
    <figure className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="font-medium">
            {bankAccounts.length > 1 ? t('Bank balance by account') : t('Bank balance')}
          </span>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {bankAccounts.map(({ id, name, color }) => (
              <li key={id} className="inline-flex items-center gap-2">
                <AccountMark color={color} />
                {name}
              </li>
            ))}
            {bankAccounts.length > 1 && (
              <li className="inline-flex items-center gap-2">
                <SeriesMark series="bankBalance" />
                {t('Total')}
              </li>
            )}
          </ul>
        </figcaption>
        <div role="group" aria-label={t('Show the bank balance')} className="flex gap-1">
          <Button
            variant={daily ? 'ghost' : 'secondary'}
            size="sm"
            aria-pressed={!daily}
            onClick={() => onDailyChange(false)}
          >
            {t('End of each period')}
          </Button>
          <Button
            variant={daily ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={daily}
            onClick={() => onDailyChange(true)}
            onPointerEnter={() => prefetchDailyBalances(filters)}
            onFocus={() => prefetchDailyBalances(filters)}
          >
            {t('Every day')}
          </Button>
        </div>
      </div>
      {daily ? (
        <DaySteps
          filters={filters}
          periods={periods}
          bankAccounts={bankAccounts}
          period={period}
          openPeriod={openPeriod}
          onSelectPeriod={onSelectPeriod}
          onAimPeriod={onAimPeriod}
        />
      ) : (
        <PeriodBars
          rows={rows}
          periods={periods}
          bankAccounts={bankAccounts}
          period={period}
          openPeriod={openPeriod}
          onSelectPeriod={onSelectPeriod}
          onAimPeriod={onAimPeriod}
        />
      )}
    </figure>
  );
}

type Period = {
  readonly key: string;
  readonly fromDate: string;
  readonly toDate: string;
  readonly totals: { readonly transactionsCount: number };
};
type ChartProps = {
  periods: readonly Period[];
} & Pick<Props, 'bankAccounts' | 'period' | 'openPeriod' | 'onSelectPeriod' | 'onAimPeriod'>;

const chartProps = {
  accessibilityLayer: true,
  // An overdrawn account hangs below zero instead of cutting into the others.
  stackOffset: 'sign',
  margin: { top: 10, right: 10, left: 0 },
  className: 'cursor-pointer',
} as const;
const xAxisProps = { dataKey: 'key', tickLine: false, axisLine: false, tickMargin: 8 } as const;
const yAxisProps = {
  tickLine: false,
  axisLine: false,
  width: 64,
  tickFormatter: (value: unknown) => compactUsd.format(Number(value)),
} as const;

function PeriodBars({
  rows,
  periods,
  bankAccounts,
  period,
  openPeriod,
  onSelectPeriod,
  onAimPeriod,
}: ChartProps & { rows: Row[] }): ReactElement {
  const pointer = usePeriodPointer({ periods, onSelectPeriod, onAimPeriod });
  return (
    <ChartContainer config={{}} className="aspect-auto h-64 w-full" dir="ltr">
      <ComposedChart {...chartProps} syncId={CHARTS_SYNC_ID} data={rows} {...pointer}>
        <CartesianGrid vertical={false} />
        <XAxis
          {...xAxisProps}
          tickFormatter={key => balancePeriodLabel(String(key), period, 'compact')}
        />
        <YAxis {...yAxisProps} />
        <ReferenceLine y={0} stroke="var(--border)" />
        <ChartTooltip
          content={({ active, payload }) => {
            const row = payload?.[0]?.payload as Row | undefined;
            return active && row?.total != null ? (
              <AccountsTooltip
                row={row}
                bankAccounts={bankAccounts}
                label={balancePeriodLabel(row.key, period, 'long')}
              />
            ) : null;
          }}
        />
        {bankAccounts.map(({ id, name, color }) => (
          <Bar
            key={id}
            name={name}
            dataKey={(row: Row) => row.held.get(id)}
            stackId="accounts"
            fill={color}
            // The gap between two accounts of one bar.
            stroke="var(--card)"
            strokeWidth={1}
            maxBarSize={48}
            radius={4}
            isAnimationActive={false}
          >
            {rows.map(({ key }) => (
              <Cell key={key} fillOpacity={openPeriod && openPeriod !== key ? 0.35 : 1} />
            ))}
          </Bar>
        ))}
        {bankAccounts.length > 1 && (
          <Line
            dataKey="total"
            name={t('Total')}
            stroke={SERIES.bankBalance.color}
            strokeWidth={2}
            dot={{ r: 3, fill: SERIES.bankBalance.color, strokeWidth: 0 }}
            isAnimationActive={false}
          />
        )}
      </ComposedChart>
    </ChartContainer>
  );
}

function DaySteps({
  filters,
  ...chart
}: ChartProps & { filters: BalanceReportFilters }): ReactElement {
  const { days, failed, retry } = useDailyBalances(filters);
  if (days) {
    return <DayStepsChart days={days} {...chart} />;
  }
  return (
    <div className="flex h-64 items-center justify-center gap-3 text-sm">
      {failed ? (
        <>
          {t('Could not load the daily balances')}
          <Button variant="outline" size="sm" onClick={() => void retry()}>
            {t('Try again')}
          </Button>
        </>
      ) : (
        <AccounterBarSpinner />
      )}
    </div>
  );
}

/** With fewer periods than this, their names say too little about where a day is. */
const MIN_PERIOD_TICKS = 3;

/** Every day of the report. It has other points than the chart above, so the two do not follow. */
function DayStepsChart({
  days,
  periods,
  bankAccounts,
  period,
  openPeriod,
  onSelectPeriod,
  onAimPeriod,
}: ChartProps & { days: readonly DailyBalance[] }): ReactElement {
  const rows = useMemo(
    () => days.map(({ date, total, held }): Row => ({ key: date, total, held })),
    [days],
  );
  const periodAt = (date: string): string | null =>
    periods.find(({ fromDate, toDate }) => fromDate <= date && date <= toDate)?.key ?? null;
  const pointer = usePeriodPointer({ periods, onSelectPeriod, onAimPeriod, periodAt });
  // The first day shown of each period, under the period's name.
  const starts = useMemo(() => {
    const names = new Map<string, string>();
    for (const { key, fromDate, toDate } of periods) {
      const first = days.find(({ date }) => fromDate <= date && date <= toDate)?.date;
      if (first) {
        names.set(first, balancePeriodLabel(key, period, 'compact'));
      }
    }
    return names.size < MIN_PERIOD_TICKS ? null : names;
  }, [days, periods, period]);
  const open = periods.find(({ key }) => key === openPeriod);
  const openDays = open
    ? days.filter(({ date }) => open.fromDate <= date && date <= open.toDate)
    : [];

  return (
    <ChartContainer config={{}} className="aspect-auto h-64 w-full" dir="ltr">
      <ComposedChart {...chartProps} data={rows} {...pointer}>
        <CartesianGrid vertical={false} />
        {openDays.length > 0 && (
          <ReferenceArea
            x1={openDays[0].date}
            x2={openDays.at(-1)!.date}
            fill="var(--muted-foreground)"
            fillOpacity={0.12}
          />
        )}
        <XAxis
          {...xAxisProps}
          ticks={starts ? [...starts.keys()] : undefined}
          minTickGap={16}
          tickFormatter={date =>
            starts?.get(String(date)) ?? formatTimelessDate(date as TimelessDateString)
          }
        />
        <YAxis {...yAxisProps} />
        <ReferenceLine y={0} stroke="var(--border)" />
        <ChartTooltip
          content={({ active, payload }) => {
            const row = payload?.[0]?.payload as Row | undefined;
            return active && row ? (
              <AccountsTooltip
                row={row}
                bankAccounts={bankAccounts}
                label={formatTimelessDate(row.key as TimelessDateString, 'dd/MM/yyyy')}
              />
            ) : null;
          }}
        />
        {bankAccounts.map(({ id, name, color }) => (
          <Area
            key={id}
            name={name}
            type="stepAfter"
            // An account that had reported nothing yet takes no room.
            dataKey={(row: Row) => row.held.get(id) ?? 0}
            stackId="accounts"
            fill={color}
            fillOpacity={0.7}
            stroke="none"
            activeDot={false}
            isAnimationActive={false}
          />
        ))}
        {bankAccounts.length > 1 && (
          <Line
            type="stepAfter"
            dataKey="total"
            name={t('Total')}
            stroke={SERIES.bankBalance.color}
            strokeWidth={1.5}
            dot={false}
            isAnimationActive={false}
          />
        )}
      </ComposedChart>
    </ChartContainer>
  );
}

function AccountsTooltip({
  row,
  bankAccounts,
  label,
}: {
  row: Row;
  bankAccounts: readonly BankAccount[];
  label: string;
}): ReactElement {
  return (
    <div className="grid min-w-48 gap-1.5 rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-xl">
      <p className="font-medium">{label}</p>
      {bankAccounts.map(({ id, name, color }) => {
        const held = row.held.get(id);
        return (
          held != null && (
            <p key={id} className="flex items-center gap-2">
              <AccountMark color={color} />
              <span className="text-muted-foreground">{name}</span>
              <span className="ms-auto ps-4 font-mono tabular-nums">{usd.format(held)}</span>
            </p>
          )
        );
      })}
      <p className="flex items-center gap-2 border-t pt-1.5 font-medium">
        {t('Total')}
        <span className="ms-auto ps-4 font-mono tabular-nums">{usd.format(row.total ?? 0)}</span>
      </p>
    </div>
  );
}
