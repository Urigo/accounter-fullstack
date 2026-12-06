import { useCallback, useEffect, type ReactElement } from 'react';
import { Info, Printer } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from 'urql';
import { Form901aReportScreenDocument } from '../../../../gql/graphql.js';
import { usePrintDocumentTitle } from '../../../../hooks/use-print-document-title.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../../../../providers/urql-error-handler.js';
import { ROUTES } from '../../../../router/routes.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import { CompetitivenessNote } from './competitiveness-note.js';
import { Form901aIssues } from './form-issues.js';
import { Form901aSheet } from './form-sheet.js';
import { countErrors, form901aFileName, resolveForm901aYear } from './helpers.js';
import { ReportControls } from './report-controls.js';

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
  // urql keeps the previous result while another year loads: never show one year as another
  const report = data?.report901a.year === year ? data.report901a : undefined;

  usePrintDocumentTitle(form901aFileName(year));

  const selectYear = useCallback(
    (next: number) => navigate(ROUTES.REPORTS.FORM_901A(next), { replace: true }),
    [navigate],
  );

  const print = () => {
    const errors = report ? countErrors(report.issues) : 0;
    if (
      errors > 0 &&
      !window.confirm(
        `The report has ${errors === 1 ? '1 unresolved error' : `${errors} unresolved errors`}: the form is not ready to file. Print it anyway?`,
      )
    ) {
      return;
    }
    window.print();
  };

  return (
    <PageLayout
      title="Form 901א"
      description="Annual notice of an industrial preferred enterprise (s.18A of the Law for the Encouragement of Capital Investments)"
      hideHeaderInPrint
      headerActions={
        <Button onClick={print} disabled={!report || fetching} className="print:hidden">
          <Printer className="size-4" />
          Print / Save PDF
        </Button>
      }
    >
      <div className="flex flex-col gap-6 pb-10 print:gap-0 print:pb-0">
        <ReportControls year={year} onYearChange={selectYear} />

        {fetching && !report && <AccounterBarSpinner className="mx-auto h-12 w-40 print:hidden" />}

        {error && (
          <Alert variant="destructive" className="print:hidden">
            <AlertTitle>Could not load the report</AlertTitle>
            <AlertDescription>
              {error.graphQLErrors[0]?.message ?? error.networkError?.message ?? error.message}
            </AlertDescription>
          </Alert>
        )}

        {report && (
          <>
            {!report.required && (
              <Alert className="print:hidden" data-testid="not-required-banner">
                <Info className="size-4" />
                <AlertTitle>Form 901א is not required for {report.year}</AlertTitle>
                <AlertDescription>
                  Per the recorded tax-incentive regime, this company is not an industrial preferred
                  enterprise in {report.year}. The form is still shown below, filled in from the
                  books.
                </AlertDescription>
              </Alert>
            )}
            <Form901aIssues data={report} />
            <CompetitivenessNote data={report} />
            <p className="text-xs text-gray-500 print:hidden" data-testid="population-footnote">
              Population figures: {report.populationSourceYear} estimates.
            </p>
            <div className={fetching ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
              <Form901aSheet data={report} />
            </div>
          </>
        )}
      </div>
    </PageLayout>
  );
}
