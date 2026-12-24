import type { ReactElement, ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import type { Currency } from '../../../../gql/graphql.js';
import { getCurrencyFormatter } from '../../../../helpers/currency.js';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type { BalanceTotals_totals$key } from '../../../../relay/__generated__/BalanceTotals_totals.graphql.js';
import type { Figures } from './balance-report-year-before.js';
import { compactPercent, SERIES, SeriesMark, usd, wholeUsd, type SeriesKey } from './series.js';
import type { BalanceReportPeriodLength } from './utils.js';

type Figure = Exclude<SeriesKey, 'cumulativeNet' | 'bankBalance'>;
const FIGURES: Figure[] = ['income', 'expense', 'net'];

function averageText(value: number, length: BalanceReportPeriodLength): string {
  // Kept left to right inside a Hebrew sentence, or the minus lands after the digits.
  const amount = `\u2066${wholeUsd.format(value)}\u2069`;
  switch (length) {
    case 'MONTHLY':
      return t('{amount} a month on average', { amount });
    case 'BI_MONTHLY':
      return t('{amount} every two months on average', { amount });
    case 'QUARTERLY':
      return t('{amount} a quarter on average', { amount });
    case 'SEMI_ANNUALLY':
      return t('{amount} every half year on average', { amount });
    case 'ANNUALLY':
      return t('{amount} a year on average', { amount });
  }
}

/** A figure of the year before, and how far this year's is from it. */
export function ChangeSince({
  value,
  before,
  withPart,
}: {
  value: number;
  before: number;
  /** Not for a net: it may cross zero, and a smaller loss would read as a fall. */
  withPart: boolean;
}): ReactElement {
  const part = Math.abs(value) / Math.abs(before) - 1;
  const amount = `\u2066${wholeUsd.format(before)}\u2069`;
  return (
    <p className="text-xs text-muted-foreground tabular-nums">
      {withPart && before !== 0
        ? t('{amount} the year before ({change})', {
            amount,
            change: `\u2066${part > 0 ? '+' : ''}${compactPercent.format(part)}\u2069`,
          })
        : t('{amount} the year before', { amount })}
    </p>
  );
}

/** A figure in its original currencies. */
export function CurrencyLines({
  amounts,
}: {
  amounts: readonly { currency: string; raw: number }[];
}): ReactElement | null {
  const lines = amounts.filter(({ raw }) => raw !== 0);
  // One line in dollars would repeat the figure above it.
  if (lines.length === 0 || (lines.length === 1 && lines[0].currency === 'USD')) {
    return null;
  }
  return (
    <ul className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums">
      {lines.map(({ currency, raw }) => (
        <li key={currency} dir="ltr">
          {getCurrencyFormatter(currency as Currency).format(raw)}
        </li>
      ))}
    </ul>
  );
}

/** One figure of the report: its name, the amount in dollars, and what is said about it. */
export function FigureTile({
  series,
  value,
  children,
}: {
  series: SeriesKey;
  value: number;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="space-y-1 rounded-lg border bg-card p-4">
      <dt className="flex items-center gap-2 text-sm text-muted-foreground">
        <SeriesMark series={series} />
        {SERIES[series].label}
      </dt>
      <dd className="space-y-1">
        <p className="text-2xl font-semibold tabular-nums">
          <span dir="ltr">{usd.format(value)}</span>
        </p>
        {children}
      </dd>
    </div>
  );
}

/**
 * Income, expense and net: of the whole report above the chart, or of one period in its details.
 * Under each, the same in the original currencies, and the average period when there are several.
 */
export function BalanceTotals({
  totals,
  average,
  before,
  children,
}: {
  totals: BalanceTotals_totals$key;
  /** How many periods the figures cover, for the average one. */
  average?: { count: number; length: BalanceReportPeriodLength };
  /** The same figures a year earlier, when the two are compared. */
  before?: Figures;
  /** A tile to show after these three. */
  children?: ReactNode;
}): ReactElement {
  const data = useFragment(
    graphql`
      fragment BalanceTotals_totals on BalanceReportTotals {
        income {
          raw
        }
        expense {
          raw
        }
        net {
          raw
        }
        byCurrency {
          currency
          income {
            raw
          }
          expense {
            raw
          }
          net {
            raw
          }
        }
        unconvertedCount
      }
    `,
    totals,
  );
  return (
    <div className="space-y-3">
      <dl
        className={cn('grid gap-4', children ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-3')}
      >
        {FIGURES.map(figure => (
          <FigureTile key={figure} series={figure} value={data[figure].raw}>
            {before && (
              <ChangeSince
                value={data[figure].raw}
                before={before[figure]}
                withPart={figure !== 'net'}
              />
            )}
            {average && average.count > 1 && (
              <p className="text-xs text-muted-foreground tabular-nums">
                {averageText(data[figure].raw / average.count, average.length)}
              </p>
            )}
            <CurrencyLines
              amounts={data.byCurrency.map(line => ({
                currency: line.currency,
                raw: line[figure].raw,
              }))}
            />
          </FigureTile>
        ))}
        {children}
      </dl>
      {data.unconvertedCount > 0 && (
        <p className="flex items-center gap-2 text-sm text-hc-honey" role="status">
          <TriangleAlert className="size-4 shrink-0" />
          {data.unconvertedCount === 1
            ? t('1 transaction counts as $0: no exchange rate was found for it.')
            : t('{count} transactions count as $0: no exchange rate was found for them.', {
                count: data.unconvertedCount,
              })}
        </p>
      )}
    </div>
  );
}
