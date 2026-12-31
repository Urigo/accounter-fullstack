import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { Printer, TriangleAlert } from 'lucide-react';
import { formatLongDate } from '../../../../helpers/dates.js';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import { useFinalizeReport1322 } from '../../../../hooks/use-finalize-report-1322.js';
import { usePrintDocumentTitle } from '../../../../hooks/use-print-document-title.js';
import { useUpdateReport1322 } from '../../../../hooks/use-update-report-1322.js';
import { t } from '../../../../i18n/index.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '../../../ui/empty.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ui/tabs.js';
import { notEndedUntil } from '../financial-statements/document-format.js';
import { ChecksList } from '../financial-statements/statements-checks.js';
import { formatFormAmount, ReloadingFade, ReportControls } from '../tax-form-print-kit/index.js';
import { FormEditingContext, type FormEditing } from '../typed-form/editing-context.js';
import { FinalizeFormDialog } from '../typed-form/finalize-form-dialog.js';
import { TypedValueActions } from '../typed-form/typed-value-actions.js';
import { useFormVersion, useFormYear } from '../typed-form/use-form-year.js';
import { VersionSwitch } from '../typed-form/version-switch.js';
import { Form1322Sheet } from './form-1322-sheet.js';
import { Form1325Sheets } from './form-1325-sheets.js';
import { formsFileName } from './helpers.js';
import { TaxReportComparison } from './tax-report-comparison.js';
import { useReport1322, type Report1322 } from './use-report-1322.js';

type WithholdingRule = Report1322['withholdingRule'];
type ForeignAssetRule = Report1322['foreignAssetRule'];

const FORMS_TAB = 'forms';
const CHECKS_TAB = 'checks';

/**
 * Forms 1322 and 1325 (נספח ג, נספח ג(1)) of a year: the capital gains and losses of the company's
 * traded securities, as printed and attached to the annual tax return. One form 1322 per kind of
 * sale, each followed by its form 1325 lines. A person can type over a computed cell of the draft
 * and choose which form a sale goes on; finalizing stores the forms as they are, once and for good.
 * The year lives in the URL (`?year=`); the business is the active one.
 */
export const Forms1322Report = (): ReactElement => (
  <RelayProvider>
    <Forms1322Screen />
  </RelayProvider>
);

function Forms1322Screen(): ReactElement {
  const { year, years, chooseYear } = useFormYear();
  const computed = useReport1322(year, 'DRAFT');
  const { refetch: refetchDraft } = computed;
  const draft = computed.report;
  const finalCopy = useReport1322(year, 'FINAL');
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

  // Counts the saved changes of the draft, for what is read beside it
  const [round, setRound] = useState(0);
  const { fetching: saving, updateReport1322 } = useUpdateReport1322();
  const save = useCallback(
    async (input: Parameters<typeof updateReport1322>[0]['input']) => {
      const saved = await updateReport1322({ year, input });
      if (saved) {
        setRound(previous => previous + 1);
      }
      return !!saved;
    },
    [updateReport1322, year],
  );
  // from finalizing until both copies are read again, the draft still looks open
  const [closing, setClosing] = useState(false);
  const editable = !!draft && !finalized && !closing && !computed.error;
  const editing = useMemo<FormEditing | null>(
    () => (editable ? { saving, saveCells: cells => save({ cells }) } : null),
    [editable, saving, save],
  );

  const { fetching: finalizing, finalizeReport1322 } = useFinalizeReport1322();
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
  usePrintDocumentTitle(formsFileName(year));

  return (
    <PageLayout
      title={t('Forms 1322 and 1325 of {year}', { year })}
      description={t(
        'Capital gains and losses of traded securities, as attached to the annual tax return.',
      )}
      hideHeaderInPrint
    >
      <ReportControls year={year} onYearChange={chooseYear} years={years}>
        {view === 'DRAFT' && draft && (
          <RuleControls
            report={draft}
            disabled={!editable || saving}
            onWithholdingRule={withholdingRule => void save({ withholdingRule })}
            onForeignAssetRule={foreignAssetRule => void save({ foreignAssetRule })}
          />
        )}
      </ReportControls>

      <Alert className="print:hidden" data-testid="awaiting-accountant">
        <TriangleAlert className="size-4" />
        <AlertTitle>{t('Do not file or rely on these figures yet')}</AlertTitle>
        <AlertDescription>
          {t(
            'They await the accountant’s answers on three points: whether commissions count in the prices, whether tax was withheld on the company’s sales, and whether a foreign security held at an Israeli bank is an asset abroad.',
          )}
        </AlertDescription>
      </Alert>

      {error && (
        <Alert variant="destructive" className="print:hidden" data-testid="report-error">
          <AlertTitle>
            {report
              ? t('Could not read forms 1322 and 1325 again')
              : t('Could not load forms 1322 and 1325')}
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
        <Tabs defaultValue={FORMS_TAB} className="print:block">
          <TabsList className="print:hidden">
            <TabsTrigger value={FORMS_TAB}>{t('Forms')}</TabsTrigger>
            <TabsTrigger value={CHECKS_TAB}>
              {t('Checks')}
              {failedChecks.length > 0 && (
                <Badge variant="destructive" data-testid="failed-checks-count">
                  {failedChecks.length}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
          <TabsContent value={FORMS_TAB} className="flex flex-col gap-4 print:block">
            <div className="flex flex-wrap items-center justify-end gap-3 print:hidden">
              {finalized && draft && (
                <VersionSwitch
                  label={t('Which copy of the forms to show')}
                  view={view}
                  onChoose={chooseVersion}
                />
              )}
              {draft && !finalized && !closing && draft.forms.length > 0 && (
                <FinalizeFormDialog
                  texts={{
                    title: t('Finalize forms 1322 and 1325 of {year}?', { year }),
                    description: t(
                      "The forms as computed now are stored as the year's final copy: their figures no longer change with the trades or the typed values, and they print without the draft mark.",
                    ),
                    notEnded: notEnded
                      ? t(
                          'The year {year} has not ended: it ends on {date}, and more securities may be sold until then.',
                          { year, date: formatLongDate(new Date(`${notEnded}T00:00:00`)) },
                        )
                      : null,
                    whyAsIs: t('Why are the forms finalized as they are?'),
                  }}
                  finalize={async reason => !!(await finalizeReport1322({ year, reason }))}
                  finalizing={finalizing}
                  failedChecks={failedChecks}
                  onFinalized={onFinalized}
                  onRefresh={refetchDraft}
                  refreshing={computed.fetching}
                />
              )}
              <Button
                type="button"
                data-testid="print-forms"
                disabled={shown.fetching || saving || !!shown.error || report.forms.length === 0}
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
            {report.forms.length === 0 ? (
              <Empty className="border print:hidden" data-testid="no-forms">
                <EmptyHeader>
                  <EmptyTitle>
                    {report.nonTradedSaleCount > 0
                      ? t('No traded securities were sold in {year}', { year })
                      : t('No securities were sold in {year}', { year })}
                  </EmptyTitle>
                  <EmptyDescription>
                    {t('Forms 1322 and 1325 are filed only for a year with sales.')}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <>
                <Totals report={report} />
                <FormEditingContext.Provider value={editing}>
                  <ReloadingFade fetching={shown.fetching || saving || !!shown.error}>
                    <div dir="ltr" data-print-mixed-pages data-testid="forms-1322">
                      {report.forms.map((form, index) => (
                        <div key={form.id}>
                          <Form1322Sheet
                            report={report}
                            form={form}
                            number={index + 1}
                            breakBefore={index > 0}
                          />
                          <Form1325Sheets report={report} form={form} />
                        </div>
                      ))}
                    </div>
                  </ReloadingFade>
                </FormEditingContext.Provider>
              </>
            )}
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
            <ChecksList checks={(draft ?? report).checks} testId="report-1322-checks" />
            {editing && draft && <TypedValueActions report={draft} editing={editing} />}
            <TaxReportComparison key={year} year={year} round={round} />
          </TabsContent>
        </Tabs>
      )}
    </PageLayout>
  );
}

/** Which form 1322 the year's sales go on, unless a sale says otherwise */
function RuleControls({
  report,
  disabled,
  onWithholdingRule,
  onForeignAssetRule,
}: {
  report: Report1322;
  disabled: boolean;
  onWithholdingRule: (rule: WithholdingRule) => void;
  onForeignAssetRule: (rule: ForeignAssetRule) => void;
}): ReactElement {
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="withholding-rule">{t('Tax withheld on')}</Label>
        <Select
          value={report.withholdingRule}
          disabled={disabled}
          onValueChange={value => onWithholdingRule(value as WithholdingRule)}
        >
          <SelectTrigger id="withholding-rule" className="w-80" data-testid="withholding-rule">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="BY_SALE">{t('The sales the bank withheld tax on')}</SelectItem>
            <SelectItem value="ALL_WITHHELD">{t('All sales of the year')}</SelectItem>
            <SelectItem value="NONE_WITHHELD">{t('No sale of the year')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="foreign-asset-rule">{t('Assets abroad')}</Label>
        <Select
          value={report.foreignAssetRule}
          disabled={disabled}
          onValueChange={value => onForeignAssetRule(value as ForeignAssetRule)}
        >
          <SelectTrigger id="foreign-asset-rule" className="w-64" data-testid="foreign-asset-rule">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="BY_ISSUER">{t('Securities of foreign issuers')}</SelectItem>
            <SelectItem value="NONE_FOREIGN">{t('No security of the year')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </>
  );
}

/** What to know about the copy shown: when it was finalized, or why the draft is not ready */
function CopyNotice({
  report,
  failedChecks,
  movedOn,
  draftFailed,
}: {
  report: Report1322;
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
              'The forms of the year are final, so their values cannot be changed. This is how they would be computed now.',
            )}
          </AlertDescription>
        </Alert>
      )}
      {report.nonTradedSaleCount > 0 && (
        <Alert data-testid="not-traded">
          <TriangleAlert className="size-4" />
          <AlertDescription>
            {t(
              'Sales of securities marked as Long-Term Investments are left out of these forms and of code 029 of form 1214, because both are only for traded securities. Sales left out: {count}, amounting to {amount}. The Checks tab lists them.',
              {
                count: report.nonTradedSaleCount,
                amount: formatFormAmount(report.nonTradedTurnover),
              },
            )}
          </AlertDescription>
        </Alert>
      )}
      {report.status === 'DRAFT' && !report.finalizedAt && failedChecks > 0 && (
        <Alert data-testid="not-ready">
          <AlertDescription>
            {t('The forms are not ready to file: see the Checks tab for what is missing.')}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}

/** The year's figures that form 1214 is concerned with. On screen only */
function Totals({ report }: { report: Report1322 }): ReactElement {
  const isCode029 = report.salesTotal === report.annualTurnover;
  return (
    <dl
      className="flex flex-wrap gap-x-10 gap-y-2 rounded-xl border bg-white p-4 text-sm print:hidden"
      data-testid="year-totals"
    >
      <div>
        <dt className="text-gray-600">
          {isCode029
            ? t('Sales of the year (field 56, code 029 of form 1214)')
            : t('Sales of the year (field 56, typed by hand)')}
        </dt>
        <dd className="font-semibold tabular-nums">
          <span dir="ltr">{formatFormAmount(report.salesTotal)}</span>
        </dd>
        <dd className="max-w-xs text-xs text-gray-500">
          {t(
            'Before commissions. The consideration column of form 1325 is after them, so it can be lower.',
          )}
        </dd>
      </div>
      {!isCode029 && (
        <div data-testid="code-029">
          <dt className="text-gray-600">{t('Code 029 of form 1214')}</dt>
          <dd className="font-semibold tabular-nums">
            <span dir="ltr">{formatFormAmount(report.annualTurnover)}</span>
          </dd>
          <dd className="max-w-xs text-xs text-gray-500">
            {t(
              'As computed from the trades. A value typed in field 56 does not change it: type it in the 1214 profile too.',
            )}
          </dd>
        </div>
      )}
      <div>
        <dt className="text-gray-600">{t('Securities losses to carry forward')}</dt>
        <dd className="font-semibold tabular-nums">
          <span dir="ltr">{formatFormAmount(report.lossesCarriedForward)}</span>
        </dd>
        <dd className="text-xs text-gray-500">
          {t('Form 1344 decides which code of form 1214 they go in.')}
        </dd>
      </div>
    </dl>
  );
}
