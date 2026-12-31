import { useEffect, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import { t } from '../../../../i18n/index.js';
import type { TaxReportComparisonQuery } from '../../../../relay/__generated__/TaxReportComparisonQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { ROUTES } from '../../../../router/routes.js';
import { Spinner } from '../../../ui/spinner.js';
import { formatFormAmount } from '../tax-form-print-kit/index.js';

const comparisonQuery = graphql`
  query TaxReportComparisonQuery($year: Int!) {
    report1322(year: $year) {
      year
      taxReportComparison {
        taxReportResult
        nonTraded
        commissions
        inflation
        formsResult
        difference
      }
    }
  }
`;

/**
 * How the result of the draft's forms follows from the securities result of the tax report. It is
 * a query of its own, because the tax report of the year takes longer to compute than the forms.
 * `round` counts the changes of the forms: each reads the comparison again.
 */
export function TaxReportComparison({
  year,
  round,
}: {
  year: number;
  round: number;
}): ReactElement {
  const [{ data, fetching, error }, refetch] = useSectionQuery<TaxReportComparisonQuery>(
    comparisonQuery,
    { year },
    { quiet: true },
  );
  useEffect(() => {
    if (round > 0) {
      void refetch();
    }
  }, [round, refetch]);

  const report = data?.report1322;
  const comparison = report?.year === year ? report.taxReportComparison : undefined;
  const lines = comparison && [
    [t('Securities result in the tax report'), comparison.taxReportResult],
    ...(comparison.nonTraded === 0
      ? []
      : [[t('Less the sales left out as not traded'), -comparison.nonTraded] as const]),
    [t('Less commissions, which the forms count in the prices'), -comparison.commissions],
    [t('Less the inflationary part of the gains'), -comparison.inflation],
    [t('Not explained by the lines above'), comparison.difference],
    [t('Gains less losses on the forms'), comparison.formsResult],
  ];

  return (
    <section className="mt-6 rounded-xl border bg-white p-4" data-testid="tax-report-comparison">
      <h2 className="flex items-center gap-2 font-semibold">
        {t('Compared with the tax report')}
        {fetching && <Spinner />}
      </h2>
      <p className="mb-3 text-sm text-gray-600">
        {t(
          'The two differ by design: the tax report keeps commissions among the expenses and does not take the inflationary part out of a gain.',
        )}{' '}
        <Link className="underline" to={ROUTES.REPORTS.TAX(year)}>
          {t('Tax report')}
        </Link>
      </p>
      {lines ? (
        <dl className="grid max-w-xl grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
          {lines.map(([caption, amount]) => (
            <div key={caption} className="contents last:font-semibold">
              <dt>{caption}</dt>
              <dd className="text-end tabular-nums" dir="ltr">
                {formatFormAmount(Number(amount))}
              </dd>
            </div>
          ))}
        </dl>
      ) : error ? (
        <p className="text-sm text-red-700">{requestErrorMessage(error)}</p>
      ) : (
        !fetching &&
        report && (
          <p className="text-sm" data-testid="no-comparison">
            {t('The tax report of the year could not be computed, so there is nothing to compare.')}
          </p>
        )
      )}
    </section>
  );
}
