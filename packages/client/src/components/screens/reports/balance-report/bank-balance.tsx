import type { ReactElement, ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type { bankBalance_accounts$key } from '../../../../relay/__generated__/bankBalance_accounts.graphql.js';
import type { bankBalance_balance$key } from '../../../../relay/__generated__/bankBalance_balance.graphql.js';
import type { bankBalance_change$key } from '../../../../relay/__generated__/bankBalance_change.graphql.js';
import type { FinancialEntityRef } from '../../../../router/routes.js';
import { FinancialEntityLink } from '../../../common/financial-entity-link.js';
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
import { AccountMark, usd, wholeUsd, type BankAccount } from './series.js';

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

/** How many of the funds or deposits behind a line are named under it. */
const NAMED_MOVES = 3;

/**
 * How the balance got from the start of some days to their end. The report's net is only a part of
 * it: money put in a deposit or a fund is not an expense, yet it leaves the bank account. Nothing
 * under a filter of counterparties or tags: a part of the money cannot explain the balance.
 */
export function BankBalanceChange({
  report,
}: {
  report: bankBalance_change$key;
}): ReactElement | null {
  const { bankBalanceChange: change } = useFragment(
    graphql`
      fragment bankBalance_change on BalanceReport {
        bankBalanceChange {
          opening {
            raw
          }
          net {
            raw
          }
          moves {
            kind
            amount {
              raw
            }
            counterparties {
              counterparty {
                __typename
                id
                name
              }
              amount {
                raw
              }
            }
          }
          otherAccounts {
            raw
          }
          timing {
            raw
          }
          other {
            raw
          }
          closing {
            raw
          }
        }
      }
    `,
    report,
  );
  if (!change) {
    return null;
  }
  const rest = [
    {
      label: t('Cards, wallets and other own accounts'),
      hint: t('Paid to them by the bank, less what the net counts on them'),
      value: change.otherAccounts.raw,
    },
    {
      label: t('Booked on another day'),
      hint: t('In the net of one period and in the balance of another'),
      value: change.timing.raw,
    },
    {
      label: t('Exchange rates and the rest'),
      hint: t(
        'Changes in the dollar value of other currencies, and what the imported transactions do not explain',
      ),
      value: change.other.raw,
    },
  ].filter(({ value }) => Math.abs(value) >= 1);
  return (
    <section className="max-w-2xl space-y-2 text-sm">
      <h2 className="font-medium">{t('Why the bank balance changed')}</h2>
      <dl>
        <ChangeLine label={t('Opening bank balance')} value={change.opening.raw} strong />
        <ChangeLine
          label={t('Net')}
          hint={t('Income less expense, as above')}
          value={change.net.raw}
        />
        {change.moves.map(({ kind, amount, counterparties }) => (
          <ChangeLine
            key={kind}
            label={kind === 'SECURITIES' ? t('To and from securities') : t('To and from deposits')}
            value={amount.raw}
          >
            {counterparties.length > 1 && (
              <ul className="text-xs text-muted-foreground">
                {counterparties.slice(0, NAMED_MOVES).map(({ counterparty, amount: moved }) => (
                  <li key={counterparty.id} className="flex gap-3">
                    <FinancialEntityLink
                      entity={counterparty as FinancialEntityRef}
                      className="min-w-0 truncate font-normal"
                    >
                      <bdi>{counterparty.name}</bdi>
                    </FinancialEntityLink>
                    <span className="tabular-nums" dir="ltr">
                      {wholeUsd.format(moved.raw)}
                    </span>
                  </li>
                ))}
                {counterparties.length > NAMED_MOVES && (
                  <li>{t('and {count} more', { count: counterparties.length - NAMED_MOVES })}</li>
                )}
              </ul>
            )}
          </ChangeLine>
        ))}
        {rest.map(line => (
          <ChangeLine key={line.label} {...line} />
        ))}
        <ChangeLine label={t('Closing bank balance')} value={change.closing.raw} strong />
      </dl>
    </section>
  );
}

function ChangeLine({
  label,
  hint,
  value,
  strong,
  children,
}: {
  label: string;
  hint?: string;
  value: number;
  /** A balance, not a change of it. */
  strong?: boolean;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="flex items-start justify-between gap-6 border-b py-1.5 last:border-b-0">
      <dt className={cn('min-w-0', strong && 'font-medium')}>
        {label}
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        {children}
      </dt>
      <dd className={cn('shrink-0 tabular-nums', strong && 'font-medium')} dir="ltr">
        {!strong && value > 0 && '+'}
        {usd.format(value)}
      </dd>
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
  <TableCell className="text-end rtl:text-start tabular-nums">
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
    <section className="space-y-2">
      <h2 className="text-sm font-medium">{t('The same by account')}</h2>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('Bank account')}</TableHead>
            <TableHead className="text-end rtl:text-start">{t('Opening')}</TableHead>
            <TableHead className="text-end rtl:text-start">{t('Change')}</TableHead>
            <TableHead className="text-end rtl:text-start">{t('Closing')}</TableHead>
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
            <TableCell>{t('Total')}</TableCell>
            <Usd value={before?.total.raw} />
            <Usd value={change(before?.total.raw, after.total.raw)} />
            <Usd value={after.total.raw} />
          </TableRow>
        </TableFooter>
      </Table>
    </section>
  );
}
