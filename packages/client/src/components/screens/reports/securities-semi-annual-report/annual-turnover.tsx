import type { ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { graphql } from 'react-relay';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { cn } from '../../../../lib/utils.js';
import type { AnnualTurnoverQuery } from '../../../../relay/__generated__/AnnualTurnoverQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { Skeleton } from '../../../ui/skeleton.js';
import { formatWholeShekels } from './helpers.js';

const annualTurnoverQuery = graphql`
  query AnnualTurnoverQuery($year: Int!, $businessId: UUID) {
    securitiesAnnualTurnover(year: $year, businessId: $businessId) {
      id
      year
      firstHalf {
        raw
      }
      secondHalf {
        raw
      }
      total {
        raw
      }
      saleCommissions {
        raw
      }
      issues {
        id
        message
      }
    }
  }
`;

type Props = {
  year: number;
  businessId?: string;
};

/**
 * The whole year's sales turnover, which form 1214 reports in code 029, next to the half the screen
 * shows. On screen only: it is not part of the letter filed for the half.
 */
export function AnnualTurnover({ year, businessId }: Props): ReactElement {
  const [{ data, fetching, error }] = useSectionQuery<AnnualTurnoverQuery>(
    annualTurnoverQuery,
    { year, businessId: businessId || null },
    { keepPreviousData: true },
  );
  const turnover = data?.securitiesAnnualTurnover;

  return (
    <section className="flex flex-col gap-3 rounded-xl border bg-white p-4 shadow-sm print:hidden">
      <div>
        <h2 className="text-sm font-semibold">
          {t('Securities sales turnover of {year}', { year: turnover?.year ?? year })}
        </h2>
        <p className="text-xs text-gray-500">
          {t(
            "The year's sales and redemptions of traded securities in the Bank Hapoalim accounts read into Accounter, before commissions. Add sales at other banks by hand. Form 1214 reports the total in code 029, unless another amount is set there by hand.",
          )}
        </p>
      </div>

      {error && <p className="text-sm text-red-700">{requestErrorMessage(error)}</p>}
      {!turnover && !error && <Skeleton className="h-12 w-full max-w-xl" />}

      {turnover && (
        <>
          <dl
            className={cn(
              'flex flex-wrap gap-x-10 gap-y-3 transition-opacity',
              fetching && 'opacity-60',
            )}
          >
            <Figure label={t('First half')} amount={turnover.firstHalf.raw} />
            <Figure label={t('Second half')} amount={turnover.secondHalf.raw} />
            <Figure label={t('Whole year (code 029)')} amount={turnover.total.raw} strong />
            <Figure
              label={t('Sale commissions (not deducted)')}
              amount={turnover.saleCommissions?.raw ?? null}
            />
          </dl>
          {turnover.issues.length > 0 && (
            <ul className="space-y-1 text-sm text-amber-800">
              {turnover.issues.map(issue => (
                <li key={issue.id} className="flex items-start gap-2">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                  <span>{serverText(issue.message)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function Figure({
  label,
  amount,
  strong = false,
}: {
  label: string;
  /** null when it could not be worked out */
  amount: number | null;
  strong?: boolean;
}): ReactElement {
  return (
    <div>
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd dir="ltr" className={cn('text-start tabular-nums', strong && 'font-semibold')}>
        {amount == null ? '—' : formatWholeShekels(amount)}
      </dd>
    </div>
  );
}
