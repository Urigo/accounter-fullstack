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
export const compactUsd = getCurrencyFormatter(Currency.Usd, {
  notation: 'compact',
  maximumFractionDigits: 1,
});
