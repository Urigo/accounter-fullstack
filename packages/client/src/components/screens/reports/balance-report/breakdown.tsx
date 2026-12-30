import { useState, type ReactElement } from 'react';
import { CircleMinus } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type { breakdown_report$key } from '../../../../relay/__generated__/breakdown_report.graphql.js';
import type { FinancialEntityRef } from '../../../../router/routes.js';
import { FinancialEntityLink } from '../../../common/financial-entity-link.js';
import { Button } from '../../../ui/button.js';
import { compactPercent, SERIES, SeriesMark, wholeUsd } from './series.js';
import type { ReportNarrowing } from './utils.js';

type Side = 'income' | 'expense';
export type BreakdownBy = 'counterparty' | 'tag';

type Share = {
  /** Null for the transactions that have no counterparty, or no tag. */
  id: string | null;
  name: string;
  /** The tags above a tag, from the top one down. */
  path: string;
  typename?: FinancialEntityRef['__typename'];
  amount: number;
  transactionsCount: number;
};

/** The sums of another report to show beside these, by counterparty or tag. */
export type SharesBefore = ReadonlyMap<string | null, number>;

/** How many of each side show before the rest is asked for. */
const SHOWN = 7;

const breakdownFragment = graphql`
  fragment breakdown_report on BalanceReport {
    incomeByCounterparty: shares(by: COUNTERPARTY, side: INCOME) {
      counterparty {
        __typename
        id
        name
      }
      amount {
        raw
      }
      transactionsCount
    }
    expenseByCounterparty: shares(by: COUNTERPARTY, side: EXPENSE) {
      counterparty {
        __typename
        id
        name
      }
      amount {
        raw
      }
      transactionsCount
    }
    incomeByTag: shares(by: TAG, side: INCOME) {
      tag {
        id
        name
        namePath
      }
      amount {
        raw
      }
      transactionsCount
    }
    expenseByTag: shares(by: TAG, side: EXPENSE) {
      tag {
        id
        name
        namePath
      }
      amount {
        raw
      }
      transactionsCount
    }
  }
`;

type AnyShare = {
  readonly counterparty?: {
    readonly __typename: string;
    readonly id: string;
    readonly name: string;
  } | null;
  readonly tag?: {
    readonly id: string;
    readonly name: string;
    readonly namePath: readonly string[] | null | undefined;
  } | null;
  readonly amount: { readonly raw: number };
  readonly transactionsCount: number;
};

function toShare({ counterparty, tag, amount, transactionsCount }: AnyShare): Share {
  const entity = counterparty ?? tag;
  return {
    id: entity?.id ?? null,
    name: entity?.name ?? '',
    path: tag?.namePath?.join(' / ') ?? '',
    typename: counterparty?.__typename as FinancialEntityRef['__typename'],
    amount: amount.raw,
    transactionsCount,
  };
}

/** Both sides of a report by one split, for the breakdown and for the one it is compared with. */
export function useShares(
  report: breakdown_report$key | null | undefined,
  by: BreakdownBy,
): Record<Side, Share[]> | null {
  const data = useFragment(breakdownFragment, report);
  if (!data) {
    return null;
  }
  return by === 'counterparty'
    ? {
        income: data.incomeByCounterparty.map(toShare),
        expense: data.expenseByCounterparty.map(toShare),
      }
    : { income: data.incomeByTag.map(toShare), expense: data.expenseByTag.map(toShare) };
}

/**
 * Who the money came from and went to, or what for: the largest first, each with its part of the
 * side. A name narrows the whole report to it; the button after it leaves it out.
 */
export function Breakdown({
  report,
  before,
  onNarrow,
}: {
  report: breakdown_report$key;
  /** The report of the year before, when the two are compared. */
  before?: breakdown_report$key | null;
  onNarrow: (narrowing: ReportNarrowing) => void;
}): ReactElement {
  const [by, setBy] = useState<BreakdownBy>('counterparty');
  const shares = useShares(report, by)!;
  const sharesBefore = useShares(before, by);
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">
          {by === 'counterparty' ? t('Who paid and who was paid') : t('What the money was for')}
        </h2>
        <div role="group" aria-label={t('Split by')} className="flex gap-1">
          {(
            [
              ['counterparty', t('Counterparties')],
              ['tag', t('Tags')],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              variant={by === value ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={by === value}
              onClick={() => setBy(value)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-x-10 gap-y-6 lg:grid-cols-2">
        {(['income', 'expense'] as const).map(side => (
          <ShareList
            // A list that was opened in full closes when the split changes.
            key={`${side}:${by}`}
            side={side}
            by={by}
            shares={shares[side]}
            before={
              sharesBefore && new Map(sharesBefore[side].map(({ id, amount }) => [id, amount]))
            }
            onNarrow={onNarrow}
          />
        ))}
      </div>
    </section>
  );
}

function ShareList({
  side,
  by,
  shares,
  before,
  onNarrow,
}: {
  side: Side;
  by: BreakdownBy;
  shares: readonly Share[];
  before: SharesBefore | null;
  onNarrow: (narrowing: ReportNarrowing) => void;
}): ReactElement {
  const [showAll, setShowAll] = useState(false);
  const total = shares.reduce((sum, { amount }) => sum + amount, 0);
  const shown = showAll ? shares : shares.slice(0, SHOWN);
  const rest = shares.slice(shown.length);
  const restAmount = rest.reduce((sum, { amount }) => sum + amount, 0);
  const largest = Math.abs(shares[0]?.amount ?? 0);
  return (
    <div className="min-w-0 space-y-2">
      <h3 className="flex items-center gap-2 text-sm text-muted-foreground">
        <SeriesMark series={side} />
        {SERIES[side].label}
      </h3>
      {shares.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {side === 'income' ? t('No money came in.') : t('No money went out.')}
        </p>
      ) : (
        <ul className={cn('space-y-1', showAll && 'max-h-96 overflow-y-auto')}>
          {shown.map(share => (
            <ShareRow
              key={share.id ?? 'none'}
              share={share}
              side={side}
              by={by}
              part={total === 0 ? 0 : share.amount / total}
              width={largest === 0 ? 0 : Math.abs(share.amount) / largest}
              before={before && (before.get(share.id) ?? 0)}
              onNarrow={onNarrow}
            />
          ))}
        </ul>
      )}
      {(rest.length > 0 || showAll) && (
        <Button variant="ghost" size="sm" onClick={() => setShowAll(all => !all)}>
          {showAll ? (
            t('Show fewer')
          ) : (
            <span>
              {t('Show {count} more', { count: rest.length })}{' '}
              <span className="text-muted-foreground tabular-nums" dir="ltr">
                {wholeUsd.format(restAmount)}
              </span>
            </span>
          )}
        </Button>
      )}
    </div>
  );
}

function ShareRow({
  share: { id, name, path, typename, amount, transactionsCount },
  side,
  by,
  part,
  width,
  before,
  onNarrow,
}: {
  share: Share;
  side: Side;
  by: BreakdownBy;
  part: number;
  width: number;
  before: number | null;
  onNarrow: (narrowing: ReportNarrowing) => void;
}): ReactElement {
  const label =
    id === null
      ? by === 'counterparty'
        ? t('No counterparty')
        : t('No tags')
      : name || t('Unnamed');
  const count =
    transactionsCount === 1
      ? t('1 transaction')
      : t('{count} transactions', { count: transactionsCount });
  return (
    <li className="group relative flex items-center gap-2 rounded-md px-2 py-1 text-sm">
      {/* The part of the side, behind the text. Decoration: the percentage says the same. */}
      <span
        aria-hidden
        className="absolute inset-y-0 start-0 rounded-md opacity-15"
        style={{ width: `${width * 100}%`, backgroundColor: SERIES[side].color }}
      />
      <span
        className="relative min-w-0 flex-1 truncate"
        title={path ? `${path} / ${label}` : label}
      >
        {id === null ? (
          <span className="text-muted-foreground">{label}</span>
        ) : (
          <button
            type="button"
            className="max-w-full truncate rounded-sm text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t('Show only {name}', { name: label })}
            onClick={() => onNarrow({ by, id, mode: 'only' })}
          >
            <bdi>{label}</bdi>
          </button>
        )}
      </span>
      {id !== null && (
        <span className="relative flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
          {typename && (
            <FinancialEntityLink
              entity={{ __typename: typename, id, name: label }}
              className="text-xs text-muted-foreground"
            >
              {t('Open')}
            </FinancialEntityLink>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label={t('Leave out {name}', { name: label })}
            title={t('Leave out {name}', { name: label })}
            onClick={() => onNarrow({ by, id, mode: 'without' })}
          >
            <CircleMinus className="size-3.5" />
          </Button>
        </span>
      )}
      <span className="relative text-end rtl:text-start tabular-nums" title={count}>
        <span dir="ltr">{wholeUsd.format(amount)}</span>
        {before !== null && (
          <span className="block text-xs text-muted-foreground">
            {before === 0
              ? t('New')
              : t('{amount} the year before', {
                  amount: `\u2066${wholeUsd.format(before)}\u2069`,
                })}
          </span>
        )}
      </span>
      <span className="relative w-11 text-end text-xs text-muted-foreground tabular-nums" dir="ltr">
        {compactPercent.format(part)}
      </span>
    </li>
  );
}
