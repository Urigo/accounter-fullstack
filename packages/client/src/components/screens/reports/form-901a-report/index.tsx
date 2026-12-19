import { useCallback, useEffect, type ReactElement } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from 'urql';
import { Form901aReportScreenDocument } from '../../../../gql/graphql.js';
import { useBusinessYearRange } from '../../../../hooks/use-business-year-range.js';
import { t } from '../../../../i18n/index.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../../../../providers/urql-error-handler.js';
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

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query Form901aReportScreen($year: Int!) {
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
      ...Form901aSheet
      ...Form901aIssues
      ...Form901aCompetitiveness
    }
  }
`;

// The page shows its own errors inline: skip the client-wide error toast
const QUERY_CONTEXT = SUPPRESS_ERROR_TOAST_CONTEXT;

/**
 * Form 901א, the annual notice of an industrial preferred enterprise: the official one-page form
 * filled in from the books, printable as an A4 PDF, with what to check before it is signed. The
 * year lives in the URL (`?year=`), so the annual audit can link to the year it closes. The report
 * omits `ownerId`: the server reports on the active business.
 */
export function Form901aReport(): ReactElement {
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

  const [{ data, fetching, error }] = useQuery({
    query: Form901aReportScreenDocument,
    variables: { year },
    context: QUERY_CONTEXT,
  });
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
