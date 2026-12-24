import type { ReactElement } from 'react';
import { Currency } from '../../../../gql/graphql.js';
import { getCurrencyFormatter } from '../../../../helpers/currency.js';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type { ChartConfig } from '../../../ui/chart.js';

/** The report's figures. One name and one colour each, in the chart, the tiles and the table. */
export const SERIES = {
  income: { label: t('Income'), color: 'var(--hc-meadow-clover)' },
  expense: { label: t('Expense'), color: 'var(--hc-meadow-propolis)' },
  net: { label: t('Net'), color: 'var(--hc-text-primary)' },
  bankBalance: { label: t('Bank balance'), color: 'var(--hc-meadow-borage)' },
  cumulativeNet: { label: t('Running net'), color: 'var(--hc-meadow-honey)' },
} satisfies ChartConfig;

export type SeriesKey = keyof typeof SERIES;
export const SERIES_KEYS = Object.keys(SERIES) as SeriesKey[];

/** One bank account of the report, and the colour it has wherever its part of the balance is shown. */
export type BankAccount = { id: string; name: string; color: string };

// Next to each other in a stack, so neighbours differ also for colour-blind readers.
const ACCOUNT_COLORS = [
  'var(--hc-meadow-bluebell)',
  'var(--hc-meadow-honey)',
  'var(--hc-meadow-heather)',
  'var(--hc-chart-1)',
];

/** The accounts that hold a part of the balance in any of the periods, in the server's order. */
export function bankAccountsOf(
  balances: readonly (
    { accounts: readonly { account: { id: string; name: string } }[] } | null | undefined
  )[],
): BankAccount[] {
  const names = new Map<string, string>();
  for (const balance of balances) {
    for (const { account } of balance?.accounts ?? []) {
      names.set(account.id, account.name);
    }
  }
  // By id, as the server lists them: an account that starts later must not move the others.
  return [...names]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, name], index) => ({
      id,
      name,
      color: ACCOUNT_COLORS[index] ?? 'var(--hc-text-secondary)',
    }));
}

/** The account's colour, beside its name. */
export function AccountMark({ color }: { color: string }): ReactElement {
  return (
    <span
      aria-hidden
      className="inline-block size-2.5 shrink-0 rounded-sm"
      style={{ backgroundColor: color }}
    />
  );
}

/** The charts of the page point at the same period together. */
export const CHARTS_SYNC_ID = 'balance-report';

/** The figure's mark: a block for a bar of the chart, a stroke for a line. */
export function SeriesMark({ series }: { series: SeriesKey }): ReactElement {
  const isBar = series === 'income' || series === 'expense';
  return (
    <span
      aria-hidden
      className={cn('inline-block shrink-0 rounded-sm', isBar ? 'size-2.5' : 'h-0.5 w-3.5')}
      style={{ backgroundColor: SERIES[series].color }}
    />
  );
}

export const usd = getCurrencyFormatter(Currency.Usd);
export const wholeUsd = getCurrencyFormatter(Currency.Usd, { maximumFractionDigits: 0 });
/** A part of a whole: `42%`, `0.4%` for one that would round to nothing, and `<0.1%` below that. */
export const compactPercent = {
  format: (part: number): string => {
    if (part !== 0 && Math.abs(part) < 0.001) {
      return '<0.1%';
    }
    return new Intl.NumberFormat('en-US', {
      style: 'percent',
      maximumFractionDigits: Math.abs(part) < 0.01 ? 1 : 0,
    }).format(part);
  },
};
export const compactUsd = getCurrencyFormatter(Currency.Usd, {
  notation: 'compact',
  maximumFractionDigits: 2,
});
