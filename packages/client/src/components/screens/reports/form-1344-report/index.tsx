import { useCallback, useEffect, useMemo, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useNavigate, useSearchParams } from 'react-router';
import { useBusinessYearRange } from '../../../../hooks/use-business-year-range.js';
import { useUpdateReport1344 } from '../../../../hooks/use-update-report-1344.js';
import { t } from '../../../../i18n/index.js';
import type { Form1344ReportQuery } from '../../../../relay/__generated__/Form1344ReportQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { ROUTES } from '../../../../router/routes.js';
import {
  countErrors,
  FormIssues,
  NotRequiredBanner,
  PrintableReportPage,
  ReloadingFade,
  ReportControls,
} from '../tax-form-print-kit/index.js';
import type { Form1344Editing } from './cell-editor.js';
import { Form1344Sheet } from './form-sheet.js';
import { form1344FileName, resolveForm1344Year, selectableForm1344Years } from './helpers.js';

const form1344ReportQuery = graphql`
  query Form1344ReportQuery($year: Int!) {
    report1344(year: $year) {
      id
      year
      required
      isYearLocked
      issues {
        id
        code
        severity
        message
      }
      ...FormSheet_report1344
    }
  }
`;

/**
 * Form 1344, the statement of losses carried forward: the official one-page form with the year's
 * losses from the tax report, where a person types the rest, printable as an A4 PDF. The year lives
 * in the URL (`?year=`). The report omits `ownerId`: the server reports on the active business, the
 * only one whose form can be edited.
 */
export const Form1344Report = (): ReactElement => (
  <RelayProvider>
    <Form1344ReportScreen />
  </RelayProvider>
);

function Form1344ReportScreen(): ReactElement {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const yearParam = searchParams.get('year');
  const year = resolveForm1344Year(yearParam);

  // A missing or invalid `?year=` falls back to a year: show it in the URL
  useEffect(() => {
    if (yearParam !== String(year)) {
      navigate(ROUTES.REPORTS.FORM_1344(year), { replace: true });
    }
  }, [yearParam, year, navigate]);

  const [{ data, fetching, error }] = useSectionQuery<Form1344ReportQuery>(
    form1344ReportQuery,
    { year },
    { keepPreviousData: true, quiet: true },
  );
  const { minYear: firstYear } = useBusinessYearRange();
  // The previous result stays while another year loads: never show one year as another
  const report = data?.report1344.year === year ? data.report1344 : undefined;

  // A loss that no column takes leaves the form empty, but the year is not free of losses
  const lossNotPlaced = report?.issues.some(({ code }) => code === 'REGULAR_RATE_LOSS_NOT_PLACED');

  const selectYear = useCallback(
    (next: number) => navigate(ROUTES.REPORTS.FORM_1344(next), { replace: true }),
    [navigate],
  );

  const { fetching: saving, updateReport1344 } = useUpdateReport1344();
  const editing = useMemo<Form1344Editing>(
    () => ({
      saving,
      saveCell: cell => updateReport1344({ year, input: { cells: [cell] } }),
      saveDetails: otherLossDetails => updateReport1344({ year, input: { otherLossDetails } }),
    }),
    [saving, updateReport1344, year],
  );

  return (
    <PrintableReportPage
      title={t('Form 1344')}
      description={t('Statement of losses carried forward, attached to the annual return')}
      printFileName={form1344FileName(year)}
      ready={report !== undefined}
      fetching={fetching || saving}
      error={error}
      errorCount={report ? countErrors(report.issues) : 0}
      controls={
        <ReportControls
          year={year}
          onYearChange={selectYear}
          years={selectableForm1344Years(new Date(), { firstYear, selectedYear: year })}
        />
      }
    >
      {report && (
        <>
          {!report.required && !lossNotPlaced && (
            <NotRequiredBanner
              title={t('Form 1344 is not required for {year}', { year: report.year })}
            >
              {t(
                'The form shows no loss for {year}. If there are losses of earlier years, type them in row 1.',
                { year: report.year },
              )}
            </NotRequiredBanner>
          )}
          <FormIssues issues={report.issues} testId="form-1344-issues" />
          <p className="text-xs text-gray-500 print:hidden" data-testid="form-1344-note">
            {report.isYearLocked
              ? t('The ledger of the year is locked, so the amounts of the form cannot be changed.')
              : t(
                  'Click a cell in rows 1, 2 or 4 to type an amount. Capital losses on the sale of fixed assets are not kept apart in the books: add them to the capital loss column by hand.',
                )}
          </p>
          <ReloadingFade fetching={fetching || saving}>
            <Form1344Sheet
              data={report}
              editing={report.isYearLocked ? undefined : editing}
              invalid={countErrors(report.issues) > 0}
            />
          </ReloadingFade>
        </>
      )}
    </PrintableReportPage>
  );
}
