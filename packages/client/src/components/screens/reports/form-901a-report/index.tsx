import { useCallback, useEffect, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useNavigate, useSearchParams } from 'react-router';
import { useBusinessYearRange } from '../../../../hooks/use-business-year-range.js';
import { t } from '../../../../i18n/index.js';
import type { Form901aReportQuery } from '../../../../relay/__generated__/Form901aReportQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { ROUTES } from '../../../../router/routes.js';
import {
  NotRequiredBanner,
  PrintableReportPage,
  ReloadingFade,
  ReportControls,
} from '../tax-form-print-kit/index.js';
import { CompetitivenessNote } from './competitiveness-note.js';
import { Form901aIssues } from './form-issues.js';
import { Form901aSheet } from './form-sheet.js';
import {
  countErrors,
  form901aFileName,
  resolveForm901aYear,
  selectableForm901aYears,
} from './helpers.js';

const form901aReportQuery = graphql`
  query Form901aReportQuery($year: Int!) {
    report901a(year: $year) {
      id
      year
      required
      populationSourceYear
      issues {
        id
        code
        severity
        message
      }
      ...FormSheet_report901a
      ...FormIssues_report
      ...CompetitivenessNote_report
    }
  }
`;

/**
 * Form 901א, the annual notice of an industrial preferred enterprise: the official one-page form
 * filled in from the books, printable as an A4 PDF, with what to check before it is signed. The
 * year lives in the URL (`?year=`), so the annual audit can link to the year it closes. The report
 * omits `ownerId`: the server reports on the active business.
 */
export const Form901aReport = (): ReactElement => (
  <RelayProvider>
    <Form901aReportScreen />
  </RelayProvider>
);

function Form901aReportScreen(): ReactElement {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const yearParam = searchParams.get('year');
  const year = resolveForm901aYear(yearParam);

  // A missing or invalid `?year=` falls back to a year: show it in the URL
  useEffect(() => {
    if (yearParam !== String(year)) {
      navigate(ROUTES.REPORTS.FORM_901A(year), { replace: true });
    }
  }, [yearParam, year, navigate]);

  const [{ data, fetching, error }] = useSectionQuery<Form901aReportQuery>(
    form901aReportQuery,
    { year },
    { keepPreviousData: true, quiet: true },
  );
  const { minYear: firstYear } = useBusinessYearRange();
  // urql keeps the previous result while another year loads: never show one year as another
  const report = data?.report901a.year === year ? data.report901a : undefined;

  const selectYear = useCallback(
    (next: number) => navigate(ROUTES.REPORTS.FORM_901A(next), { replace: true }),
    [navigate],
  );

  return (
    <PrintableReportPage
      title={t('Form 901א')}
      description={t(
        'Annual notice of an industrial preferred enterprise (s.18A of the Law for the Encouragement of Capital Investments)',
      )}
      printFileName={form901aFileName(year)}
      ready={report !== undefined}
      fetching={fetching}
      error={error}
      errorCount={report ? countErrors(report.issues) : 0}
      controls={
        <ReportControls
          year={year}
          onYearChange={selectYear}
          years={selectableForm901aYears(new Date(), { firstYear, selectedYear: year })}
        />
      }
    >
      {report && (
        <>
          {!report.required && (
            <NotRequiredBanner
              title={t('Form 901א is not required for {year}', { year: report.year })}
            >
              {t(
                'Per the recorded tax-incentive regime, this company is not an industrial preferred enterprise in {year}. The form is still shown below, filled in from the books.',
                { year: report.year },
              )}
            </NotRequiredBanner>
          )}
          <Form901aIssues data={report} />
          <CompetitivenessNote data={report} />
          <p className="text-xs text-gray-500 print:hidden" data-testid="population-footnote">
            {t('Population figures: {year} estimates.', { year: report.populationSourceYear })}
          </p>
          <ReloadingFade fetching={fetching}>
            <Form901aSheet data={report} />
          </ReloadingFade>
        </>
      )}
    </PrintableReportPage>
  );
}
