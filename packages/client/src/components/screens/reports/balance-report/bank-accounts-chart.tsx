import { useMemo, type ReactElement } from 'react';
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
import type { bankAccountsChart_report$key } from '../../../../relay/__generated__/bankAccountsChart_report.graphql.js';
import { ChartContainer, ChartTooltip } from '../../../ui/chart.js';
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

type Row = { key: string; total: number | null; held: Map<string, number> };

type Props = {
  report: bankAccountsChart_report$key;
  bankAccounts: readonly BankAccount[];
  period: BalanceReportPeriodLength;
  /** The period whose details are open below; the others step back. */
  openPeriod: string | null;
  onSelectPeriod: (key: string) => void;
  onAimPeriod: (key: string | null) => void;
};

/**
 * The bank balance at each period's end, split into the accounts that hold it: one bar a period,
 * the accounts stacked in it, and a line for all of them together, which an overdrawn account pulls
 * below the top of the bar.
 */
export function BankAccountsChart({
  report,
  bankAccounts,
  period,
  openPeriod,
  onSelectPeriod,
  onAimPeriod,
}: Props): ReactElement {
  const { periods } = useFragment(
    graphql`
      fragment bankAccountsChart_report on BalanceReport {
        periods {
          key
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
  const pointer = usePeriodPointer({ periods, onSelectPeriod, onAimPeriod });

  return (
    <figure className="space-y-3">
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
      <ChartContainer config={{}} className="aspect-auto h-64 w-full" dir="ltr">
        <ComposedChart
          accessibilityLayer
          syncId={CHARTS_SYNC_ID}
          data={rows}
          // An overdrawn account hangs below zero instead of cutting into the others.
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
    </figure>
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
