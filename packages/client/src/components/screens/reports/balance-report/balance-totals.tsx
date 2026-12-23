import type { ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import type { Currency } from '../../../../gql/graphql.js';
import { getCurrencyFormatter } from '../../../../helpers/currency.js';
import { t } from '../../../../i18n/index.js';
import type {
  BalanceTotals_totals$data,
  BalanceTotals_totals$key,
} from '../../../../relay/__generated__/BalanceTotals_totals.graphql.js';
import { SERIES, SeriesMark, usd, wholeUsd, type SeriesKey } from './series.js';
import type { BalanceReportPeriodLength } from './utils.js';

type Figure = Exclude<SeriesKey, 'cumulativeNet'>;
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

function CurrencyLines({
  byCurrency,
  figure,
}: {
  byCurrency: BalanceTotals_totals$data['byCurrency'];
  figure: Figure;
}): ReactElement | null {
  const lines = byCurrency.filter(currency => currency[figure].raw !== 0);
  // One line in dollars would repeat the figure above it.
  if (lines.length === 0 || (lines.length === 1 && lines[0].currency === 'USD')) {
    return null;
  }
  return (
    <ul className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums">
      {lines.map(line => (
        <li key={line.currency} dir="ltr">
          {getCurrencyFormatter(line.currency as Currency).format(line[figure].raw)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Income, expense and net: of the whole report above the chart, or of one period in its details.
 * Under each, the same in the original currencies, and the average period when there are several.
 */
export function BalanceTotals({
  totals,
  average,
}: {
  totals: BalanceTotals_totals$key;
  /** How many periods the figures cover, for the average one. */
  average?: { count: number; length: BalanceReportPeriodLength };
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
      <dl className="grid gap-4 md:grid-cols-3">
        {FIGURES.map(figure => (
          <div key={figure} className="space-y-1 rounded-lg border bg-card p-4">
            <dt className="flex items-center gap-2 text-sm text-muted-foreground">
              <SeriesMark series={figure} />
              {SERIES[figure].label}
            </dt>
            <dd className="space-y-1">
              <p className="text-2xl font-semibold tabular-nums">
                <span dir="ltr">{usd.format(data[figure].raw)}</span>
              </p>
              {average && average.count > 1 && (
                <p className="text-xs text-muted-foreground tabular-nums">
                  {averageText(data[figure].raw / average.count, average.length)}
                </p>
              )}
              <CurrencyLines byCurrency={data.byCurrency} figure={figure} />
            </dd>
          </div>
        ))}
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
