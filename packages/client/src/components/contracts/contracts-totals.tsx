import type { ReactElement, ReactNode } from 'react';
import { getCurrencyFormatter } from '../../helpers/currency.js';
import { t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import {
  RENEWAL_NOTICE_DAYS,
  type ContractsSummary,
  type CurrencyAmount,
} from './contracts-model.js';

export const wholeAmount = ({ currency, raw }: CurrencyAmount): string =>
  getCurrencyFormatter(currency, { maximumFractionDigits: Number.isInteger(raw) ? 0 : 2 }).format(
    raw,
  );

function Tile({
  label,
  children,
  note,
  className,
}: {
  label: string;
  children: ReactNode;
  note?: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <div className={cn('space-y-1 rounded-lg border bg-card p-3 sm:p-4', className)}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="space-y-1">
        <p className="text-xl font-semibold sm:text-2xl tabular-nums">{children}</p>
        {note && <p className="text-xs text-muted-foreground tabular-nums">{note}</p>}
      </dd>
    </div>
  );
}

/** The largest currency as the figure, and the others under it. */
function amountParts(amounts: readonly CurrencyAmount[]): { main: ReactNode; others: string } {
  const [main, ...others] = amounts;
  return {
    main: main ? <span dir="ltr">{wholeAmount(main)}</span> : '–',
    // Kept left to right inside a Hebrew line.
    others: others.map(amount => `\u2066+ ${wholeAmount(amount)}\u2069`).join('  '),
  };
}

/** What the contracts add up to today. Currencies are listed, not converted. */
export function ContractsTotals({
  summary,
  onShowAttention,
}: {
  summary: ContractsSummary;
  onShowAttention: () => void;
}): ReactElement {
  const { current, upcoming, monthlyCount, ending, attention } = summary;
  const annual = amountParts(summary.annualValue);
  const monthly = amountParts(summary.monthlyBilling);
  const endingValue = amountParts(ending.annualValue);
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile label={t('Yearly value')} note={annual.others}>
        {annual.main}
      </Tile>
      <Tile
        label={t('Billed every month')}
        note={[t('{count} monthly contracts', { count: monthlyCount }), monthly.others]
          .filter(Boolean)
          .join('  ')}
      >
        {monthly.main}
      </Tile>
      <Tile
        label={t('Active contracts')}
        note={upcoming > 0 && t('{count} of them start later', { count: upcoming })}
      >
        {current}
      </Tile>
      <Tile
        label={t('Due for renewal')}
        note={
          <>
            {ending.count > 0 ? (
              <>
                {endingValue.main} {endingValue.others}
              </>
            ) : (
              t('Nothing ends in the next {days} days', { days: RENEWAL_NOTICE_DAYS })
            )}
            {attention > 0 && (
              <button
                type="button"
                className="ms-2 rounded-sm underline underline-offset-2 hover:text-foreground"
                onClick={onShowAttention}
              >
                {t('{count} need attention', { count: attention })}
              </button>
            )}
          </>
        }
      >
        {ending.count}
      </Tile>
    </dl>
  );
}
