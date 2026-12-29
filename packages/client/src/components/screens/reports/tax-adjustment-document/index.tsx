import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { formatLongDate } from '../../../../helpers/dates.js';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import {
  includeYears,
  listYearsLatestFirst,
  useBusinessYearRange,
} from '../../../../hooks/use-business-year-range.js';
import { useInitializeTaxAdjustmentDocumentSettings } from '../../../../hooks/use-initialize-tax-adjustment-document-settings.js';
import { usePrintDocumentTitle } from '../../../../hooks/use-print-document-title.js';
import { t } from '../../../../i18n/index.js';
import type { TaxAdjustmentDocumentQuery } from '../../../../relay/__generated__/TaxAdjustmentDocumentQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { ROUTES } from '../../../../router/routes.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '../../../ui/empty.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ui/tabs.js';
import { notEndedUntil } from '../financial-statements/document-format.js';
import { ChecksList } from '../financial-statements/statements-checks.js';
import { resolveStatementsYear } from '../financial-statements/years.js';
import { ReportControls } from '../tax-form-print-kit/index.js';
import { DocumentSheets } from './document-sheets.js';
import { FinalizeDocumentDialog } from './finalize-dialog.js';
import { DocumentSettingsEditor } from './settings-editor.js';
import { documentFileName, parseSettings } from './settings.js';
import { useTaxDocument, type DocumentVersion, type TaxDocumentRead } from './use-tax-document.js';

const settingsQuery = graphql`
  query TaxAdjustmentDocumentQuery($year: Int!) {
    taxAdjustmentDocumentSettings(year: $year) {
      id
      year
      settings
      inheritFromYear
      defaultLabels {
        key
        label
      }
      defaultTableTitle
      finalizedAt
      updatedAt
    }
  }
`;

const DOCUMENT_TAB = 'document';
const CHECKS_TAB = 'checks';
const SETTINGS_TAB = 'settings';

/**
 * The tax adjustment report (דוח התאמה למס) of a year as the document that is signed and filed:
 * the accountant's covering letter and the adjustment table, the checks that say whether it is
 * ready, and the settings (the letter's text, the captions, who signs). The screen is laid out as
 * the financial statements' one is, and shares its print kit, its checks list and its fields. The
 * year lives in the URL (`?year=`); the business is the active one.
 */
export const TaxAdjustmentDocument = (): ReactElement => (
  <RelayProvider>
    <TaxAdjustmentDocumentScreen />
  </RelayProvider>
);

function TaxAdjustmentDocumentScreen(): ReactElement {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const yearParam = searchParams.get('year');
  const { minYear: firstYear } = useBusinessYearRange();
  const year = resolveStatementsYear(yearParam);

  // A missing or invalid `?year=` falls back to a year: show it in the URL
  useEffect(() => {
    if (yearParam !== String(year)) {
      navigate({ search: `?year=${year}` }, { replace: true });
    }
  }, [yearParam, year, navigate]);

  const [{ data, fetching, error }, refetchSettings] = useSectionQuery<TaxAdjustmentDocumentQuery>(
    settingsQuery,
    { year },
    { keepPreviousData: true, quiet: true },
  );
  const read = data?.taxAdjustmentDocumentSettings;
  // The previous result stays while another year loads: never show one year as another
  const info = read?.year === year ? read : undefined;
  const settings = useMemo(() => parseSettings(info?.settings), [info?.settings]);
  const noSettings = info?.settings == null;

  const computed = useTaxDocument(year, 'DRAFT', noSettings);
  const { refetch: refetchDocument } = computed;
  const draft = computed.document;
  // A finalized year has two copies to show: the stored one, and the draft as computed now. The
  // stored one is shown first unless the draft has moved on from it; the person's choice wins.
  const finalizedAt = draft?.finalizedAt ?? null;
  const [chosenView, setChosenView] = useState<{ year: number; version: DocumentVersion }>();
  const defaultView: DocumentVersion =
    finalizedAt && draft?.differsFromFinal !== true ? 'FINAL' : 'DRAFT';
  const chosen = chosenView?.year === year ? chosenView.version : defaultView;
  const view: DocumentVersion = finalizedAt ? chosen : 'DRAFT';
  const finalCopy = useTaxDocument(year, 'FINAL', noSettings || view !== 'FINAL');
  const { refetch: refetchFinal } = finalCopy;
  const shown = view === 'FINAL' ? finalCopy : computed;
  const onFinalized = useCallback(() => {
    setChosenView({ year, version: 'FINAL' });
    void refetchDocument();
    void refetchFinal();
  }, [year, refetchDocument, refetchFinal]);
  const failedChecks = useMemo(
    () => (draft?.checks ?? []).filter(check => check.status === 'FAIL'),
    [draft?.checks],
  );
  usePrintDocumentTitle(documentFileName(year));
  const [tab, setTab] = useState(DOCUMENT_TAB);

  const { fetching: starting, initializeTaxAdjustmentDocumentSettings } =
    useInitializeTaxAdjustmentDocumentSettings();
  const start = useCallback(
    async (fromYear: number | undefined) => {
      // With no year the person chose the standard text, and the server is told so: left to
      // itself it copies the latest earlier year that has settings.
      const started = await initializeTaxAdjustmentDocumentSettings(
        fromYear === undefined ? { year, fromStandardText: true } : { year, fromYear },
      );
      if (started) {
        void refetchSettings();
      }
    },
    [initializeTaxAdjustmentDocumentSettings, year, refetchSettings],
  );

  // The editor's draft is dropped when the saved settings are read again: its key changes
  const [editorRound, setEditorRound] = useState(0);
  const [dirty, setDirty] = useState(false);
  const onSaved = useCallback(() => {
    void refetchSettings();
    void refetchDocument();
  }, [refetchSettings, refetchDocument]);
  const readStored = useCallback(() => {
    void refetchSettings();
    setEditorRound(round => round + 1);
  }, [refetchSettings]);
  const selectYear = useCallback(
    (next: number) => {
      if (
        dirty &&
        !window.confirm(
          t('The settings have unsaved changes. Leave {year} without saving?', { year }),
        )
      ) {
        return;
      }
      setDirty(false);
      navigate({ search: `?year=${next}` }, { replace: true });
    },
    [navigate, year, dirty],
  );

  const years = useMemo(() => {
    const current = new Date().getFullYear();
    return listYearsLatestFirst(
      includeYears({ minYear: Math.min(firstYear, current), maxYear: current }, [year]),
    );
  }, [firstYear, year]);

  return (
    <PageLayout
      title={t('Tax adjustment report {year}', { year })}
      description={t(
        'The tax report as the document that is signed and filed: the accountant’s covering letter and the adjustment table.',
      )}
      hideHeaderInPrint
    >
      <ReportControls year={year} onYearChange={selectYear} years={years}>
        <Link
          className="pb-2 text-sm underline"
          to={ROUTES.REPORTS.TAX(year)}
          data-testid="tax-report-link"
        >
          {t('The tax report of {year}, with the breakdown of each line', { year })}
        </Link>
      </ReportControls>

      {error && !info && (
        <Alert variant="destructive" className="print:hidden" data-testid="settings-error">
          <AlertTitle>{t('Could not load the tax adjustment document')}</AlertTitle>
          <AlertDescription>{requestErrorMessage(error)}</AlertDescription>
        </Alert>
      )}
      {!info && fetching && <AccounterBarSpinner />}

      {info && info.settings === null && (
        <Empty className="border print:hidden" data-testid="start-document">
          <EmptyHeader>
            <EmptyTitle>
              {t('The tax adjustment document of {year} is not started yet', { year })}
            </EmptyTitle>
            <EmptyDescription>
              {info.inheritFromYear == null
                ? t(
                    'It starts from a standard covering letter, to be replaced by the accountant’s own wording.',
                  )
                : t(
                    'It can start from the letter, the captions and the signatories of {fromYear}. The copied letter is not reviewed, and its dates are cleared.',
                    { fromYear: info.inheritFromYear },
                  )}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row justify-center">
            {info.inheritFromYear != null && (
              <Button
                type="button"
                disabled={starting}
                data-testid="start-from-year"
                onClick={() => void start(info.inheritFromYear ?? undefined)}
              >
                {t('Start from {fromYear}', { fromYear: info.inheritFromYear })}
              </Button>
            )}
            <Button
              type="button"
              variant={info.inheritFromYear == null ? 'default' : 'outline'}
              disabled={starting}
              data-testid="start-from-standard"
              onClick={() => void start(undefined)}
            >
              {t('Start from the standard letter')}
            </Button>
          </EmptyContent>
        </Empty>
      )}

      {info && info.settings !== null && (
        <Tabs value={tab} onValueChange={setTab} className="print:block">
          <TabsList className="print:hidden">
            <TabsTrigger value={DOCUMENT_TAB}>{t('Document')}</TabsTrigger>
            <TabsTrigger value={CHECKS_TAB}>
              {t('Checks')}
              {computed.failedChecks > 0 && (
                <Badge variant="destructive" data-testid="failed-checks-count">
                  {computed.failedChecks}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value={SETTINGS_TAB}>
              {t('Settings')}
              {dirty && (
                <span
                  role="img"
                  aria-label={t('Unsaved changes')}
                  title={t('Unsaved changes')}
                  className="size-2 rounded-full bg-amber-500"
                  data-testid="settings-unsaved-mark"
                />
              )}
            </TabsTrigger>
          </TabsList>
          <TabsContent value={DOCUMENT_TAB}>
            <DocumentRead read={shown}>
              {(document, stale) => (
                <DocumentSheets
                  data={document}
                  fetching={shown.fetching}
                  stale={stale}
                  toolbar={
                    <>
                      {finalizedAt && (
                        <div
                          role="group"
                          aria-label={t('Which copy of the document to show')}
                          className="me-auto inline-flex rounded-lg bg-gray-100 p-[3px]"
                          data-testid="version-switch"
                        >
                          {(
                            [
                              ['DRAFT', t('Draft')],
                              ['FINAL', t('Final')],
                            ] as const
                          ).map(([version, label]) => (
                            <Button
                              key={version}
                              type="button"
                              size="sm"
                              variant={view === version ? 'outline' : 'ghost'}
                              aria-pressed={view === version}
                              data-version={version}
                              onClick={() => setChosenView({ year, version })}
                            >
                              {label}
                            </Button>
                          ))}
                        </div>
                      )}
                      <FinalizeDocumentDialog
                        year={year}
                        failedChecks={failedChecks}
                        notEndedUntil={notEndedUntil(draft?.periodEnd)}
                        again={finalizedAt !== null}
                        blocked={
                          dirty ? t('Save the settings before finalizing the document') : undefined
                        }
                        onFinalized={onFinalized}
                        onRefresh={refetchDocument}
                        refreshing={computed.fetching}
                      />
                    </>
                  }
                  notice={
                    view === 'FINAL' ? (
                      <div
                        className="rounded-xl border bg-white p-3 text-sm"
                        data-testid="finalized-line"
                      >
                        <p className="font-medium">
                          {t('Finalized on {date}', {
                            date: formatLongDate(new Date(document.finalizedAt ?? finalizedAt!)),
                          })}
                        </p>
                        {document.finalizeReason && (
                          <p className="text-gray-600" data-testid="finalize-reason-line">
                            {t('Reason:')} <bdi dir="auto">{document.finalizeReason}</bdi>
                          </p>
                        )}
                      </div>
                    ) : document.differsFromFinal ? (
                      <Alert data-testid="differs-from-final">
                        <AlertDescription>
                          {t('The books or settings changed since the document was finalized')}
                        </AlertDescription>
                      </Alert>
                    ) : computed.failedChecks > 0 ? (
                      <Alert data-testid="not-ready">
                        <AlertDescription>
                          {t(
                            'The document is not ready to sign: see the Checks tab for what is missing.',
                          )}
                        </AlertDescription>
                      </Alert>
                    ) : null
                  }
                />
              )}
            </DocumentRead>
          </TabsContent>
          <TabsContent value={CHECKS_TAB} className="print:hidden">
            <DocumentRead read={computed}>
              {document => <ChecksList checks={document.checks} testId="document-checks" />}
            </DocumentRead>
          </TabsContent>
          {/* Kept mounted while another tab shows, or leaving the tab would drop the draft */}
          <TabsContent
            value={SETTINGS_TAB}
            forceMount
            className="data-[state=inactive]:hidden print:hidden"
          >
            {settings ? (
              <DocumentSettingsEditor
                // A draft belongs to one year and to one saved state of it
                key={`${year}:${info.updatedAt ?? ''}:${editorRound}`}
                year={year}
                settings={settings}
                updatedAt={info.updatedAt ?? null}
                defaultLabels={info.defaultLabels}
                defaultTableTitle={info.defaultTableTitle}
                finalizedAt={finalizedAt ?? info.finalizedAt ?? null}
                onSaved={onSaved}
                onDirtyChange={setDirty}
                onReadStored={readStored}
              />
            ) : (
              <Alert variant="destructive" data-testid="unreadable-settings">
                <AlertTitle>{t('The saved settings cannot be read')}</AlertTitle>
                <AlertDescription>
                  {t('They are not shaped as this screen expects, so they are not shown.')}
                </AlertDescription>
              </Alert>
            )}
          </TabsContent>
        </Tabs>
      )}
    </PageLayout>
  );
}

type DocumentReadProps = {
  read: TaxDocumentRead;
  /** `stale`: the last read failed, and this is the document of an earlier one */
  children: (document: NonNullable<TaxDocumentRead['document']>, stale: boolean) => ReactElement;
};

/** The wait and the failure around a tab that shows the computed document. On screen only. */
function DocumentRead({ read, children }: DocumentReadProps): ReactElement {
  const { document, fetching, error } = read;
  if (document) {
    if (!error) {
      return children(document, false);
    }
    return (
      <div className="flex flex-col gap-4 print:block">
        <Alert variant="destructive" className="print:hidden" data-testid="document-stale">
          <AlertTitle>{t('Could not read the tax adjustment document again')}</AlertTitle>
          <AlertDescription>
            <p>
              {t(
                'What is shown below was read earlier and may not include the latest changes, so it cannot be printed.',
              )}
            </p>
            <p>{requestErrorMessage(error)}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2 w-fit"
              disabled={fetching}
              data-testid="document-retry"
              onClick={() => void read.refetch()}
            >
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
        {children(document, true)}
      </div>
    );
  }
  if (error) {
    return (
      <Alert variant="destructive" className="print:hidden" data-testid="document-error">
        <AlertTitle>{t('Could not load the tax adjustment document')}</AlertTitle>
        <AlertDescription>{requestErrorMessage(error)}</AlertDescription>
      </Alert>
    );
  }
  return <AccounterBarSpinner />;
}
