import type { ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { t } from '../../../../i18n/index.js';
import type { bankBalance_balance$key } from '../../../../relay/__generated__/bankBalance_balance.graphql.js';
import { CurrencyLines, FigureTile } from './balance-totals.js';
import { usd } from './series.js';

/** What the bank accounts held at the end of a period, next to the period's income and expense. */
export function BankBalanceTile({ balance }: { balance: bankBalance_balance$key }): ReactElement {
  const { total, byCurrency, asOfDate, unconvertedCurrencies } = useFragment(
    graphql`
      fragment bankBalance_balance on BalanceReportBankBalance {
        total {
          raw
        }
        byCurrency {
          raw
          currency
        }
        asOfDate
        unconvertedCurrencies
      }
    `,
    balance,
  );
  return (
    <FigureTile series="bankBalance" value={total.raw}>
      <p className="text-xs text-muted-foreground tabular-nums">
        {t('Last reported on {date}', { date: formatTimelessDate(asOfDate, 'dd/MM/yyyy') })}
      </p>
      <CurrencyLines amounts={byCurrency} />
      {unconvertedCurrencies.length > 0 && (
        <p className="flex items-center gap-2 text-xs text-hc-honey" role="status">
          <TriangleAlert className="size-3.5 shrink-0" />
          {t('Without {currencies}: no exchange rate was found.', {
            currencies: unconvertedCurrencies.join(', '),
          })}
        </p>
      )}
    </FigureTile>
  );
}

/**
 * How the balance got from the start of some days to their end. The report's net is only a part of
 * it: moves to a deposit or a fund are not an expense, yet they leave the bank account.
 */
export function BankBalanceChange({
  opening,
  net,
  closing,
}: {
  opening: number;
  net: number;
  closing: number;
}): ReactElement {
  const steps = [
    { label: t('Opening bank balance'), value: opening },
    { label: t('Net'), value: net },
    { label: t('Other changes'), value: closing - opening - net },
    { label: t('Closing bank balance'), value: closing },
  ];
  return (
    <div className="space-y-1 text-sm">
      <dl className="flex flex-wrap gap-x-6 gap-y-1">
        {steps.map(({ label, value }) => (
          <div key={label} className="flex items-baseline gap-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums" dir="ltr">
              {usd.format(value)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        {t(
          'Other changes are money moved to or from deposits, securities, cards and wallets, payments the bank booked on another day, and changes in exchange rates.',
        )}
      </p>
    </div>
  );
}
