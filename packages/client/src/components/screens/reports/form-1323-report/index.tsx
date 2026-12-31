import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { Printer, TriangleAlert } from 'lucide-react';
import { formatLongDate } from '../../../../helpers/dates.js';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import { useFinalizeReport1323 } from '../../../../hooks/use-finalize-report-1323.js';
import { usePrintDocumentTitle } from '../../../../hooks/use-print-document-title.js';
import { useUpdateReport1323 } from '../../../../hooks/use-update-report-1323.js';
import { t } from '../../../../i18n/index.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ui/tabs.js';
import { notEndedUntil } from '../financial-statements/document-format.js';
import { ChecksList } from '../financial-statements/statements-checks.js';
import { ReloadingFade, ReportControls } from '../tax-form-print-kit/index.js';
import { FormEditingContext, type FormEditing } from '../typed-form/editing-context.js';
import { FinalizeFormDialog } from '../typed-form/finalize-form-dialog.js';
import { TypedValueActions } from '../typed-form/typed-value-actions.js';
import { useFormVersion, useFormYear } from '../typed-form/use-form-year.js';
import { VersionSwitch } from '../typed-form/version-switch.js';
import { ForeignTaxCredit } from './foreign-tax-credit.js';
import { Form1323Sheets } from './form-1323-sheets.js';
import { useReport1323, type Report1323 } from './use-report-1323.js';

const FORM_TAB = 'form';
const CHECKS_TAB = 'checks';

/**
 * Form 1323 (נספח ד) of a year: the company's income from abroad and the foreign tax paid on it, as
 * printed and attached to the annual tax return. Dividends, interest and sales of foreign
 * securities come from the books; a person types the rest, and can type over what is computed.
 * Finalizing stores the form as it is, once and for good. The year lives in the URL (`?year=`); the
 * business is the active one.
 */
export const Form1323Report = (): ReactElement => (
  <RelayProvider>
    <Form1323Screen />
  </RelayProvider>
);

function Form1323Screen(): ReactElement {
  const { year, years, chooseYear } = useFormYear();
  const computed = useReport1323(year, 'DRAFT');
  const { refetch: refetchDraft } = computed;
  const draft = computed.report;
  const finalCopy = useReport1323(year, 'FINAL');
  const { refetch: refetchFinal } = finalCopy;
  const { finalized, view, chooseVersion } = useFormVersion(year, draft, finalCopy.report);
  const shown = view === 'FINAL' ? finalCopy : computed;
  const { report } = shown;
  // a draft that cannot be computed is no error yet while there may be a final copy to show
  const error = report || !finalCopy.fetching ? shown.error : undefined;
  const readAgain = useCallback(() => {
    void refetchDraft();
    void refetchFinal();
  }, [refetchDraft, refetchFinal]);

  const { fetching: saving, updateReport1323 } = useUpdateReport1323();
  // from finalizing until both copies are read again, the draft still looks open
  const [closing, setClosing] = useState(false);
  const editable = !!draft && !finalized && !closing && !computed.error;
  const editing = useMemo<FormEditing | null>(
    () =>
      editable
        ? {
            saving,
            saveCells: async cells => !!(await updateReport1323({ year, input: { cells } })),
          }
        : null,
    [editable, saving, updateReport1323, year],
  );

  const { fetching: finalizing, finalizeReport1323 } = useFinalizeReport1323();
  const notEnded = notEndedUntil(`${year}-12-31`);
  const onFinalized = useCallback(() => {
    chooseVersion('FINAL');
    setClosing(true);
    void Promise.all([refetchDraft(), refetchFinal()]).finally(() => setClosing(false));
  }, [chooseVersion, refetchDraft, refetchFinal]);
  const failedChecks = useMemo(
    () => (draft?.checks ?? []).filter(check => check.status === 'FAIL'),
    [draft?.checks],
  );
  // the browser names a printed page after its title
  usePrintDocumentTitle(`form-1323-${year}`);

  return (
    <PageLayout
      title={t('Form 1323 of {year}', { year })}
      description={t(
        'Income from abroad and the foreign tax paid on it, as attached to the annual tax return.',
      )}
      hideHeaderInPrint
    >
      <ReportControls year={year} onYearChange={chooseYear} years={years} />

      <Alert className="print:hidden" data-testid="awaiting-accountant">
        <TriangleAlert className="size-4" />
        <AlertTitle>{t('Do not file or rely on these figures yet')}</AlertTitle>
        <AlertDescription>
          {t(
            'They await the accountant’s answers on how dividends, interest and losses from abroad are stated, and whether the capital loss also stays in form 1344.',
          )}
        </AlertDescription>
      </Alert>

      {error && (
        <Alert variant="destructive" className="print:hidden" data-testid="report-error">
          <AlertTitle>
            {report ? t('Could not read form 1323 again') : t('Could not load form 1323')}
          </AlertTitle>
          <AlertDescription>
            {report && (
              <p>
                {t(
                  'What is shown below was read earlier and may not include the latest changes, so it cannot be printed.',
                )}
              </p>
            )}
            <p>{requestErrorMessage(error)}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2 w-fit"
              disabled={shown.fetching}
              onClick={readAgain}
            >
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {!report && !error && <AccounterBarSpinner />}

      {report && (
        <Tabs defaultValue={FORM_TAB} className="print:block">
          <TabsList className="print:hidden">
            <TabsTrigger value={FORM_TAB}>{t('Form')}</TabsTrigger>
            <TabsTrigger value={CHECKS_TAB}>
              {t('Checks')}
              {failedChecks.length > 0 && (
                <Badge variant="destructive" data-testid="failed-checks-count">
                  {failedChecks.length}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
          <TabsContent value={FORM_TAB} className="flex flex-col gap-4 print:block">
            <div className="flex flex-wrap items-center justify-end gap-3 print:hidden">
              {finalized && draft && (
                <VersionSwitch
                  label={t('Which copy of the form to show')}
                  view={view}
                  onChoose={chooseVersion}
                />
              )}
              {draft && !finalized && !closing && draft.hasContent && (
                <FinalizeFormDialog
                  texts={{
                    title: t('Finalize form 1323 of {year}?', { year }),
                    description: t(
                      "The form as computed now is stored as the year's final copy: its figures no longer change with the books or the typed values, and it prints without the draft mark.",
                    ),
                    notEnded: notEnded
                      ? t(
                          'The year {year} has not ended: it ends on {date}, and more income may come until then.',
                          { year, date: formatLongDate(new Date(`${notEnded}T00:00:00`)) },
                        )
                      : null,
                    whyAsIs: t('Why is the form finalized as it is?'),
                  }}
                  finalize={async reason => !!(await finalizeReport1323({ year, reason }))}
                  finalizing={finalizing}
                  failedChecks={failedChecks}
                  onFinalized={onFinalized}
                  onRefresh={refetchDraft}
                  refreshing={computed.fetching}
                />
              )}
              <Button
                type="button"
                data-testid="print-form"
                disabled={shown.fetching || saving || !!shown.error || !report.hasContent}
                onClick={() => window.print()}
              >
                <Printer className="size-4" />
                {t('Print / Save PDF')}
              </Button>
            </div>
            <CopyNotice
              report={report}
              failedChecks={failedChecks.length}
              movedOn={draft?.differsFromFinal === true}
              draftFailed={finalized && !draft && !!computed.error}
            />
            <FormEditingContext.Provider value={editing}>
              <ReloadingFade fetching={shown.fetching || saving || !!shown.error}>
                <div dir="ltr" data-testid="form-1323">
                  <Form1323Sheets report={report} />
                </div>
              </ReloadingFade>
            </FormEditingContext.Provider>
          </TabsContent>
          <TabsContent value={CHECKS_TAB} className="print:hidden">
            {finalized && draft && (
              <Alert className="mb-4" data-testid="checks-of-draft">
                <AlertDescription>
                  {t(
                    'The year is final. What is shown here is of the figures as computed now, not of the final copy.',
                  )}
                </AlertDescription>
              </Alert>
            )}
            <ChecksList checks={(draft ?? report).checks} testId="report-1323-checks" />
            {editing && draft && <TypedValueActions report={draft} editing={editing} />}
            <ForeignTaxCredit report={draft ?? report} />
          </TabsContent>
        </Tabs>
      )}
    </PageLayout>
  );
}

/** What to know about the copy shown: when it was finalized, or why the draft is not ready */
function CopyNotice({
  report,
  failedChecks,
  movedOn,
  draftFailed,
}: {
  report: Report1323;
  failedChecks: number;
  /** Whether the draft of a finalized year now differs from its final copy */
  movedOn: boolean;
  /** Whether a finalized year could not be computed now, so that only its final copy is known */
  draftFailed: boolean;
}): ReactElement {
  return (
    <div className="flex flex-col gap-3 empty:hidden print:hidden">
      {report.status === 'FINAL' && report.finalizedAt && (
        <div className="rounded-xl border bg-white p-3 text-sm" data-testid="finalized-line">
          <p className="font-medium">
            {t('Finalized on {date}', { date: formatLongDate(new Date(report.finalizedAt)) })}
          </p>
          {report.finalizeReason && (
            <p className="text-gray-600" data-testid="finalize-reason-line">
              {t('Reason:')} <bdi dir="auto">{report.finalizeReason}</bdi>
            </p>
          )}
        </div>
      )}
      {movedOn && (
        <Alert data-testid="differs-from-final">
          <AlertDescription>
            {t(
              'The figures as computed now differ from the final copy. The final copy stays as it is.',
            )}
          </AlertDescription>
        </Alert>
      )}
      {draftFailed && (
        <Alert data-testid="draft-failed">
          <AlertDescription>
            {t(
              'The figures could not be computed now, so the final copy is compared with nothing.',
            )}
          </AlertDescription>
        </Alert>
      )}
      {report.status === 'DRAFT' && report.finalizedAt && (
        <Alert data-testid="year-final">
          <AlertDescription>
            {t(
              'The form of the year is final, so its values cannot be changed. This is how it would be computed now.',
            )}
          </AlertDescription>
        </Alert>
      )}
      {!report.hasContent && (
        <Alert data-testid="no-content">
          <AlertDescription>
            {t(
              'The books have no dividends, interest or sales of foreign securities this year. The form is filed only for a year with income, tax or losses from abroad: type them if there were any.',
            )}
          </AlertDescription>
        </Alert>
      )}
      {report.status === 'DRAFT' &&
        !report.finalizedAt &&
        report.hasContent &&
        failedChecks > 0 && (
          <Alert data-testid="not-ready">
            <AlertDescription>
              {t('The form is not ready to file: see the Checks tab for what is missing.')}
            </AlertDescription>
          </Alert>
        )}
    </div>
  );
}
