import type { ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { t } from '../../../../i18n/index.js';
import type { bankBalance_accounts$key } from '../../../../relay/__generated__/bankBalance_accounts.graphql.js';
import type { bankBalance_balance$key } from '../../../../relay/__generated__/bankBalance_balance.graphql.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { CurrencyLines, FigureTile } from './balance-totals.js';
import { AccountMark, usd, type BankAccount } from './series.js';

/** What the bank accounts held at the end of a period, next to the period's income and expense. */
export function BankBalanceTile({
  balance,
  bankAccounts,
}: {
  balance: bankBalance_balance$key;
  bankAccounts: readonly BankAccount[];
}): ReactElement {
  const { total, byCurrency, accounts, asOfDate, unconvertedCurrencies } = useFragment(
    graphql`
      fragment bankBalance_balance on BalanceReportBankBalance {
        total {
          raw
        }
        byCurrency {
          raw
          currency
        }
        accounts {
          account {
            id
          }
          total {
            raw
          }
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
      {bankAccounts.length > 1 && (
        <ul className="space-y-0.5 text-xs tabular-nums">
          {bankAccounts.map(({ id, name, color }) => {
            const held = accounts.find(({ account }) => account.id === id);
            return (
              held && (
                <li key={id} className="flex items-center gap-2">
                  <AccountMark color={color} />
                  <span className="min-w-0 truncate text-muted-foreground">{name}</span>
                  <span className="ms-auto font-medium" dir="ltr">
                    {usd.format(held.total.raw)}
                  </span>
                </li>
              )
            );
          })}
        </ul>
      )}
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

const accountsFragment = graphql`
  fragment bankBalance_accounts on BalanceReportBankBalance {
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
      byCurrency {
        raw
        currency
      }
    }
  }
`;

const Usd = ({ value }: { value: number | undefined }): ReactElement => (
  <TableCell className="text-end tabular-nums">
    {value == null ? '–' : <span dir="ltr">{usd.format(value)}</span>}
  </TableCell>
);

/** Each account at the start and at the end of a period, and all of them together. */
export function BankAccountsTable({
  opening,
  closing,
  bankAccounts,
}: {
  /** Null when no bank had reported a balance before the period. */
  opening: bankBalance_accounts$key | null | undefined;
  closing: bankBalance_accounts$key;
  bankAccounts: readonly BankAccount[];
}): ReactElement {
  const before = useFragment(accountsFragment, opening);
  const after = useFragment(accountsFragment, closing);
  const held = (balance: typeof before, id: string) =>
    balance?.accounts.find(({ account }) => account.id === id);
  const change = (from: number | undefined, to: number | undefined) =>
    from == null || to == null ? undefined : to - from;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Bank account')}</TableHead>
          <TableHead>{t('In its currencies')}</TableHead>
          <TableHead className="text-end">{t('Opening bank balance')}</TableHead>
          <TableHead className="text-end">{t('Change')}</TableHead>
          <TableHead className="text-end">{t('Closing bank balance')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {bankAccounts.map(({ id, name, color }) => {
          const from = held(before, id)?.total.raw;
          const to = held(after, id);
          // An account that starts later has no part in this period yet.
          return (
            to && (
              <TableRow key={id}>
                <TableCell>
                  <span className="inline-flex items-center gap-2">
                    <AccountMark color={color} />
                    {name}
                  </span>
                </TableCell>
                <TableCell>
                  <CurrencyLines amounts={to.byCurrency} />
                </TableCell>
                <Usd value={from} />
                <Usd value={change(from, to.total.raw)} />
                <Usd value={to.total.raw} />
              </TableRow>
            )
          );
        })}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={2}>{t('Total')}</TableCell>
          <Usd value={before?.total.raw} />
          <Usd value={change(before?.total.raw, after.total.raw)} />
          <Usd value={after.total.raw} />
        </TableRow>
      </TableFooter>
    </Table>
  );
}
