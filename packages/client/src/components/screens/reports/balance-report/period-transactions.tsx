import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import type { Currency } from '../../../../gql/graphql.js';
import { getCurrencyFormatter } from '../../../../helpers/currency.js';
import { formatTimelessDate, type TimelessDateString } from '../../../../helpers/dates.js';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type {
  periodTransactions_report$data,
  periodTransactions_report$key,
} from '../../../../relay/__generated__/periodTransactions_report.graphql.js';
import {
  usePrefetchChargeDetails,
  usePrefetchOnApproach,
} from '../../../../relay/all-charges/prefetch-on-approach.js';
import type { FinancialEntityRef } from '../../../../router/routes.js';
import { escapeCsvField } from '../../../charges/charges-csv.js';
import { DiscussionCounter } from '../../../charges/discussions/discussion-counter.js';
import type { DiscussionTarget } from '../../../charges/discussions/item-discussions-dialog.js';
import { isRowToggleClick } from '../../../charges/row-toggle-click.js';
import { DownloadCSVButton } from '../../../common/buttons/download-csv-button.js';
import { FinancialEntityLink } from '../../../common/financial-entity-link.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Button } from '../../../ui/button.js';
import { Input } from '../../../ui/input.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { usd } from './series.js';

// The details of a charge bring most of All Charges with them, and only an opened row needs them.
const loadRowExpansion = () => import('../../../../relay/all-charges/row-expansion.js');
const RowExpansion = lazy(() => loadRowExpansion().then(m => ({ default: m.RowExpansion })));

const ItemDiscussionsDialog = lazy(() =>
  import('../../../charges/discussions/item-discussions-dialog.js').then(m => ({
    default: m.ItemDiscussionsDialog,
  })),
);

/** How many rows are drawn at first, and how many more on each request. */
const PAGE = 50;

/** What a phone has no room for. The date goes under the counterparty there. */
const WIDE_ONLY = 'hidden md:table-cell';

type Row = periodTransactions_report$data['transactions'][number];

const dateOf = ({ transaction }: Row): TimelessDateString =>
  (transaction.effectiveDate ?? transaction.eventDate) as TimelessDateString;

export function transactionsCsv(rows: readonly Row[]): string {
  const header = ['Date', 'Bank date', 'Counterparty', 'Description', 'Account', 'Amount'];
  return [
    [...header, 'Currency', 'Amount USD', 'Charge'],
    ...rows.map(row => {
      const { transaction, amountUsd } = row;
      return [
        dateOf(row),
        transaction.eventDate,
        transaction.counterparty?.name ?? '',
        transaction.sourceDescription,
        transaction.account.name,
        transaction.amount.raw.toFixed(2),
        transaction.amount.currency,
        amountUsd?.raw.toFixed(2) ?? '',
        transaction.chargeId,
      ];
    }),
  ]
    .map(row => row.map(escapeCsvField).join(','))
    .join('\n');
}

/**
 * The transactions the report counts over some days, the largest first. A row opens its charge
 * under itself, as on All Charges, and that is where a transaction is edited.
 */
export function PeriodTransactions({
  report,
  label,
  fileName,
  onChange,
}: {
  report: periodTransactions_report$key;
  label: string;
  fileName: string;
  /** Something was edited, and the report's figures may have changed with it. */
  onChange: () => void;
}): ReactElement {
  const { transactions } = useFragment(
    graphql`
      fragment periodTransactions_report on BalanceReport {
        transactions {
          amountUsd {
            raw
          }
          transaction {
            id
            chargeId
            eventDate
            effectiveDate
            sourceDescription
            discussionSummary {
              total
              open
            }
            amount {
              raw
              currency
            }
            account {
              id
              name
            }
            counterparty {
              __typename
              id
              name
            }
          }
        }
      }
    `,
    report,
  );
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim().toLowerCase());
  const found = useMemo(
    () =>
      term === ''
        ? transactions
        : transactions.filter(({ transaction, amountUsd }) =>
            [
              transaction.counterparty?.name,
              transaction.sourceDescription,
              transaction.account.name,
              String(transaction.amount.raw),
              amountUsd && String(amountUsd.raw),
            ].some(text => text?.toLowerCase().includes(term)),
          ),
    [transactions, term],
  );
  const [limit, setLimit] = useState(PAGE);
  const [openId, setOpenId] = useState<string | null>(null);
  // The counter on a row opens that transaction's discussions.
  const [discussed, setDiscussed] = useState<DiscussionTarget | null>(null);
  const approach = usePrefetchOnApproach(usePrefetchChargeDetails());
  useEffect(() => void loadRowExpansion(), []);

  const createCsv = useCallback(
    async () => ({ fileContent: transactionsCsv(found), fileName }),
    [found, fileName],
  );
  const shown = found.slice(0, limit);
  const inOtherCurrencies = transactions.some(
    ({ transaction }) => transaction.amount.currency !== 'USD',
  );

  return (
    <section aria-label={t('{period} transactions', { period: label })} className="space-y-2">
      {discussed && (
        <Suspense>
          <ItemDiscussionsDialog
            target={discussed}
            onClose={() => setDiscussed(null)}
            onChange={onChange}
          />
        </Suspense>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-medium">{t('Transactions')}</h2>
        <p className="text-sm text-muted-foreground">
          {t('Largest first. A row opens its charge.')}
        </p>
        <div className="ms-auto flex items-center gap-2">
          <Input
            type="search"
            className="h-8 w-44 md:w-56"
            placeholder={t('Search these transactions')}
            aria-label={t('Search these transactions')}
            value={search}
            onChange={event => {
              setSearch(event.target.value);
              setLimit(PAGE);
            }}
          />
          <DownloadCSVButton
            createFileVariables={createCsv}
            label={t('Download these transactions as CSV')}
            buttonProps={{ variant: 'ghost', size: 'icon', className: 'size-8' }}
          />
        </div>
      </div>
      {found.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {t('No transaction matches the search.')}
        </p>
      ) : (
        <div {...approach}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <span className="sr-only">{t('Details')}</span>
                </TableHead>
                <TableHead className={WIDE_ONLY}>{t('Date')}</TableHead>
                <TableHead>{t('Counterparty')}</TableHead>
                <TableHead className={WIDE_ONLY}>{t('Description')}</TableHead>
                <TableHead className={WIDE_ONLY}>{t('Account')}</TableHead>
                <TableHead className="text-end rtl:text-start">{t('Amount')}</TableHead>
                {inOtherCurrencies && (
                  <TableHead className={cn('text-end rtl:text-start', WIDE_ONLY)}>
                    {t('In USD')}
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map(row => (
                <TransactionRow
                  key={row.transaction.id}
                  row={row}
                  withUsd={inOtherCurrencies}
                  isOpen={openId === row.transaction.id}
                  onToggle={setOpenId}
                  onDiscuss={id => setDiscussed({ kind: 'transaction', id })}
                  onChange={onChange}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {found.length > shown.length && (
        <div className="flex items-center justify-center gap-3 text-sm text-muted-foreground">
          {t('{shown} of {count} shown', { shown: shown.length, count: found.length })}
          <Button variant="outline" size="sm" onClick={() => setLimit(count => count + PAGE)}>
            {t('Show more')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setLimit(found.length)}>
            {t('Show all')}
          </Button>
        </div>
      )}
    </section>
  );
}

function TransactionRow({
  row,
  withUsd,
  isOpen,
  onToggle,
  onDiscuss,
  onChange,
}: {
  row: Row;
  withUsd: boolean;
  isOpen: boolean;
  onToggle: (id: string | null) => void;
  onDiscuss: (id: string) => void;
  onChange: () => void;
}): ReactElement {
  const { transaction, amountUsd } = row;
  const { id, chargeId, eventDate, amount, counterparty, sourceDescription, account } = transaction;
  const toggle = () => onToggle(isOpen ? null : id);
  const date = dateOf(row);
  const name = counterparty?.name ?? (sourceDescription || t('No counterparty'));
  return (
    <Fragment>
      <TableRow
        data-charge-id={chargeId}
        data-state={isOpen ? 'selected' : undefined}
        className="cursor-pointer"
        onClick={event => {
          if (isRowToggleClick(event)) {
            toggle();
          }
        }}
      >
        <TableCell className="py-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-expanded={isOpen}
            aria-label={t('Charge of {name}', { name })}
            onClick={toggle}
          >
            {isOpen ? (
              <ChevronDown className="size-4" />
            ) : (
              <ChevronRight className="size-4 rtl:rotate-180" />
            )}
          </Button>
        </TableCell>
        <TableCell className={cn('py-1 tabular-nums', WIDE_ONLY)}>
          {formatTimelessDate(date)}
          {eventDate !== date && (
            <span className="block text-xs text-muted-foreground">
              {t('Booked {date}', {
                date: formatTimelessDate(eventDate as TimelessDateString),
              })}
            </span>
          )}
        </TableCell>
        <TableCell className="max-w-32 truncate py-1 font-medium md:max-w-64">
          {counterparty ? (
            <FinancialEntityLink entity={counterparty as FinancialEntityRef}>
              <bdi>{counterparty.name}</bdi>
            </FinancialEntityLink>
          ) : (
            <span className="font-normal text-hc-honey">{t('No counterparty')}</span>
          )}
          <span className="block text-xs font-normal text-muted-foreground tabular-nums md:hidden">
            {formatTimelessDate(date)}
          </span>
        </TableCell>
        <TableCell
          className={cn('py-1 text-muted-foreground', WIDE_ONLY)}
          title={sourceDescription}
        >
          <span className="flex items-center gap-2">
            <bdi className="max-w-80 truncate">{sourceDescription}</bdi>
            <DiscussionCounter
              summary={transaction.discussionSummary}
              onOpen={() => onDiscuss(id)}
            />
          </span>
        </TableCell>
        <TableCell className={cn('py-1 text-muted-foreground', WIDE_ONLY)}>
          {account.name}
        </TableCell>
        <TableCell className="py-1 text-end rtl:text-start tabular-nums">
          <span dir="ltr">
            {getCurrencyFormatter(amount.currency as Currency).format(amount.raw)}
          </span>
        </TableCell>
        {withUsd && (
          <TableCell
            className={cn(
              'py-1 text-end rtl:text-start tabular-nums',
              WIDE_ONLY,
              !amountUsd && 'text-hc-honey',
            )}
            title={amountUsd ? undefined : t('No exchange rate was found.')}
          >
            {amountUsd ? <span dir="ltr">{usd.format(amountUsd.raw)}</span> : '–'}
          </TableCell>
        )}
      </TableRow>
      {isOpen && (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={withUsd ? 7 : 6} className="whitespace-normal">
            {/* It scrolls in here: its width must not stretch the transactions. */}
            <div className="overflow-x-auto contain-inline-size">
              <Suspense fallback={<AccounterBarSpinner className="mx-auto my-5" />}>
                <RowExpansion
                  chargeId={chargeId}
                  expandAll={false}
                  batchDetails={undefined}
                  onChange={onChange}
                  onChargeDeleted={() => {
                    onToggle(null);
                    onChange();
                  }}
                />
              </Suspense>
            </div>
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  );
}
