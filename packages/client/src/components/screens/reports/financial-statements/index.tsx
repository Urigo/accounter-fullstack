import { useCallback, useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { formatLongDate } from '../../../../helpers/dates.js';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import {
  includeYears,
  listYearsLatestFirst,
  useBusinessYearRange,
} from '../../../../hooks/use-business-year-range.js';
import { useInitializeFinancialStatementsSettings } from '../../../../hooks/use-initialize-financial-statements-settings.js';
import { usePrintDocumentTitle } from '../../../../hooks/use-print-document-title.js';
import { t } from '../../../../i18n/index.js';
import { UserContext } from '../../../../providers/user-context.js';
import type { FinancialStatementsQuery } from '../../../../relay/__generated__/FinancialStatementsQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { ROUTES } from '../../../../router/routes.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '../../../ui/empty.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ui/tabs.js';
import { ReportControls } from '../tax-form-print-kit/index.js';
import { notEndedUntil, statementsFileName } from './document-format.js';
import { FinalizeDialog } from './finalize-dialog.js';
import { parseSettings } from './settings-draft.js';
import { SettingsEditor, type SavedStatementsSettings } from './settings-editor.js';
import { StartSettings } from './start-settings.js';
import { StatementsChecks } from './statements-checks.js';
import { StatementsDocument } from './statements-document.js';
import {
  useStatementsDocument,
  type StatementsDocumentRead,
  type StatementsVersion,
} from './use-statements-document.js';
import { resolveStatementsYear } from './years.js';

const financialStatementsQuery = graphql`
  query FinancialStatementsQuery($year: Int!) {
    financialStatementsSettings(year: $year) {
      id
      year
      settings
      inheritFromYear
      balanceSheetTemplateName
      profitAndLossTemplateName
      finalizedAt
      updatedAt
    }
  }
`;

/** The screen's query variables, shared with the route loader so both send one request. */
export function financialStatementsVariables(
  searchParams: URLSearchParams,
): FinancialStatementsQuery['variables'] {
  return { year: resolveStatementsYear(searchParams.get('year')) };
}

type StatementsInfo = FinancialStatementsQuery['response']['financialStatementsSettings'];

/**
 * The tabs of a year that has settings: the document as it prints, the checks of it, and the
 * settings both are built from. Finalizing joins them here.
 */
const DOCUMENT_TAB = 'document';
const CHECKS_TAB = 'checks';
const SETTINGS_TAB = 'settings';

type TemplateLineProps = { label: string; name: string | null };

function TemplateLine({ label, name }: TemplateLineProps): ReactElement {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-gray-500">{label}</span>
      {name ? (
        <bdi dir="auto" className="font-medium">
          {name}
        </bdi>
      ) : (
        <span className="text-amber-800">{t('No template chosen')}</span>
      )}
    </div>
  );
}

/**
 * The annual financial statements (דוחות כספיים) of a year: the document as it prints, the checks
 * that say whether it is ready, and the settings, which say what each statement row adds up from
 * the year's dynamic report templates, the notes and who signs. The year lives in the URL
 * (`?year=`), so the annual audit can link to the year it closes; the business is the active one.
 */
export const FinancialStatements = (): ReactElement => (
  <RelayProvider>
    <FinancialStatementsScreen />
  </RelayProvider>
);

function FinancialStatementsScreen(): ReactElement {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const yearParam = searchParams.get('year');
  const { minYear: firstYear } = useBusinessYearRange();
  const { year } = financialStatementsVariables(searchParams);

  // A missing or invalid `?year=` falls back to a year: show it in the URL
  useEffect(() => {
    if (yearParam !== String(year)) {
      navigate({ search: `?year=${year}` }, { replace: true });
    }
  }, [yearParam, year, navigate]);

  // Each answer as the server gave it: the editor copies it into a draft, and a store update
  // behind it must not be taken for a newer answer.
  const [{ data, fetching, error }, refetchSettings] = useSectionQuery<FinancialStatementsQuery>(
    financialStatementsQuery,
    { year },
    { keepPreviousData: true, quiet: true, asAnswered: true },
  );
  // What the last save or start stored, which is newer than what the page read. It is dropped
  // when the year or the business changes: on coming back, the year is read again, and a copy kept
  // from before could be older than what someone else has saved since.
  const [stored, setStored] = useState<StatementsInfo | null>(null);
  const { userContext } = useContext(UserContext);
  const memberships = userContext?.context.memberships;
  const scopeKey = (userContext?.context.activeReadScope ?? []).join(',');
  useEffect(() => setStored(null), [year, scopeKey]);
  const read = data?.financialStatementsSettings;
  // The previous result stays while another year loads: never show one year as another
  const info = stored?.year === year ? stored : read?.year === year ? read : undefined;
  const settings = useMemo(() => parseSettings(info?.settings), [info?.settings]);
  // Which business a start or a save writes to, named when the user has more than one: the
  // settings carry their owner in their id (`<business id>:<year>`).
  const ownerId = info ? info.id.slice(0, info.id.lastIndexOf(':')) : undefined;
  const businessName = useMemo(() => {
    if (!info || !memberships || memberships.length < 2) {
      return null;
    }
    const ownerId = info.id.slice(0, info.id.lastIndexOf(':')).toLowerCase();
    const membership = memberships.find(({ businessId }) => businessId.toLowerCase() === ownerId);
    return membership?.businessName || null;
  }, [info, memberships]);

  // The document and its checks are computed from the saved settings, so a year with none has
  // neither, and each save is followed by another read.
  const noSettings = info?.settings == null;
  const computed = useStatementsDocument(year, 'DRAFT', noSettings);
  const { refetch: refetchDocument } = computed;
  // Reading the stored settings again, asked for after a save was refused because they changed:
  // the copy of the last save is dropped, the year is read, and once the answer is here the editor
  // merges it into the draft, or opens anew on it when the person discards the draft. A read that
  // fails leaves the editor and its draft as they are.
  const [readingStored, setReadingStored] = useState<'merge' | 'replace' | null>(null);
  const [editorRound, setEditorRound] = useState(0);
  const [mergeRound, setMergeRound] = useState(0);
  const readStored = useCallback(
    ({ keepDraft }: { keepDraft: boolean }) => {
      setReadingStored(keepDraft ? 'merge' : 'replace');
      void refetchSettings();
    },
    [refetchSettings],
  );
  useEffect(() => {
    if (!readingStored || fetching) {
      return;
    }
    setReadingStored(null);
    if (!error) {
      setStored(null);
      const nextRound = readingStored === 'merge' ? setMergeRound : setEditorRound;
      nextRound(round => round + 1);
      void refetchDocument();
    }
  }, [readingStored, fetching, error, refetchDocument]);
  const draft = computed.statements;
  // A finalized year has two copies to show: the stored one, and the draft as computed now. The
  // stored one is shown first unless the draft has moved on from it; the person's choice, made
  // for one year, wins.
  const finalizedAt = draft?.finalizedAt ?? null;
  const [chosenView, setChosenView] = useState<{ year: number; version: StatementsVersion }>();
  const defaultView: StatementsVersion =
    finalizedAt && draft?.differsFromFinal !== true ? 'FINAL' : 'DRAFT';
  const chosen = chosenView?.year === year ? chosenView.version : defaultView;
  const view: StatementsVersion = finalizedAt ? chosen : 'DRAFT';
  const finalCopy = useStatementsDocument(year, 'FINAL', noSettings || view !== 'FINAL');
  const { refetch: refetchFinal } = finalCopy;
  const shown = view === 'FINAL' ? finalCopy : computed;
  const onFinalized = useCallback(() => {
    setChosenView({ year, version: 'FINAL' });
    void refetchDocument();
    void refetchFinal();
  }, [year, refetchDocument, refetchFinal]);
  // Said on both copies, and quietly: nothing in the books or the settings changed.
  const roundingNote = draft?.differsFromFinalByRounding ? (
    <p className="text-gray-600" data-testid="differs-by-rounding">
      {t('The final copy differs from the draft only by rounding')}
    </p>
  ) : null;
  const failedChecks = useMemo(
    () => (draft?.checks ?? []).filter(check => check.status === 'FAIL'),
    [draft?.checks],
  );
  const onSaved = useCallback(
    (saved: SavedStatementsSettings) => {
      setStored(saved);
      void refetchDocument();
    },
    [refetchDocument],
  );
  usePrintDocumentTitle(statementsFileName(year));
  // The tab the person chose; until then the document, which is what the screen is for.
  const [tab, setTab] = useState(DOCUMENT_TAB);

  const { fetching: starting, initializeFinancialStatementsSettings } =
    useInitializeFinancialStatementsSettings();
  const start = useCallback(
    async (fromYear: number | undefined) => {
      // The year the person saw is named. With none they chose the standard layout, and the server
      // is told so: left to itself it copies the latest earlier year that has settings.
      const started = await initializeFinancialStatementsSettings(
        fromYear === undefined ? { year, fromStandardLayout: true } : { year, fromYear },
      );
      if (started) {
        setStored(started);
      }
    },
    [initializeFinancialStatementsSettings, year],
  );

  // The settings editor stays mounted behind the other tabs, so its draft outlives a look at the
  // document; its tab says when there is something unsaved in it.
  const [dirty, setDirty] = useState(false);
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

  // From the business's first year to the current one; the year shown stays listed outside it.
  const years = useMemo(() => {
    const current = new Date().getFullYear();
    return listYearsLatestFirst(
      includeYears({ minYear: Math.min(firstYear, current), maxYear: current }, [year]),
    );
  }, [firstYear, year]);

  const templateNames = useMemo(
    () => ({
      balanceSheet: info?.balanceSheetTemplateName ?? null,
      profitAndLoss: info?.profitAndLossTemplateName ?? null,
    }),
    [info?.balanceSheetTemplateName, info?.profitAndLossTemplateName],
  );
  const templateMissing = !!info && (!templateNames.balanceSheet || !templateNames.profitAndLoss);

  return (
    <PageLayout
      title={t('Financial statements {year}', { year })}
      description={t(
        'The annual statements the auditor signs: balance sheet, profit and loss, retained earnings and notes.',
      )}
      hideHeaderInPrint
    >
      <ReportControls year={year} onYearChange={selectYear} years={years}>
        {businessName && (
          <div className="flex flex-col gap-0.5" data-testid="statements-business">
            <span className="text-xs text-gray-500">
              {t('Business whose statements these are')}
            </span>
            <bdi dir="auto" className="font-medium">
              {businessName}
            </bdi>
          </div>
        )}
        {info && (
          <div className="flex flex-wrap gap-6" data-testid="statement-templates">
            <TemplateLine label={t('Balance sheet template')} name={templateNames.balanceSheet} />
            <TemplateLine
              label={t('Profit and loss template')}
              name={templateNames.profitAndLoss}
            />
          </div>
        )}
      </ReportControls>

      {templateMissing && (
        <Alert className="print:hidden" data-testid="template-hint">
          <AlertTitle>{t('A dynamic report template is missing')}</AlertTitle>
          <AlertDescription>
            <p>
              {t(
                'The statements are built from the balance sheet and the profit and loss templates of the year. Rows can be linked once both are chosen.',
              )}
            </p>
            <Link className="underline" to={ROUTES.WORKFLOWS.ANNUAL_AUDIT(year)}>
              {t('Choose the templates in the annual audit')}
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {error && !info && (
        <Alert variant="destructive" className="print:hidden" data-testid="statements-error">
          <AlertTitle>{t('Could not load the financial statements settings')}</AlertTitle>
          <AlertDescription>{requestErrorMessage(error)}</AlertDescription>
        </Alert>
      )}
      {!info && fetching && <AccounterBarSpinner />}

      {info && info.settings === null && (
        <StartSettings
          // A choice belongs to one year
          key={year}
          year={year}
          inheritFromYear={info.inheritFromYear ?? null}
          starting={starting}
          onStart={start}
        />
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
            <StatementsRead read={shown} year={year}>
              {(statements, stale) => (
                <StatementsDocument
                  data={statements}
                  fetching={shown.fetching}
                  stale={stale}
                  toolbar={
                    <>
                      {finalizedAt && (
                        <div
                          role="group"
                          aria-label={t('Which copy of the statements to show')}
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
                      <FinalizeDialog
                        year={year}
                        failedChecks={failedChecks}
                        notEndedUntil={notEndedUntil(draft?.periodEnd)}
                        again={finalizedAt !== null}
                        blocked={
                          dirty
                            ? t('Save the settings before finalizing the statements')
                            : undefined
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
                            date: formatLongDate(new Date(statements.finalizedAt ?? finalizedAt!)),
                          })}
                        </p>
                        {statements.finalizeReason && (
                          <p className="text-gray-600" data-testid="finalize-reason-line">
                            {t('Reason:')} <bdi dir="auto">{statements.finalizeReason}</bdi>
                          </p>
                        )}
                        {roundingNote}
                      </div>
                    ) : statements.differsFromFinal ? (
                      <Alert data-testid="differs-from-final">
                        <AlertDescription>
                          {t('The books or settings changed since the statements were finalized')}
                        </AlertDescription>
                      </Alert>
                    ) : (
                      roundingNote && (
                        <div className="rounded-xl border bg-white p-3 text-sm">{roundingNote}</div>
                      )
                    )
                  }
                />
              )}
            </StatementsRead>
          </TabsContent>
          <TabsContent value={CHECKS_TAB} className="print:hidden">
            <StatementsRead read={computed} year={year}>
              {statements => <StatementsChecks data={statements} />}
            </StatementsRead>
          </TabsContent>
          {/* Kept mounted while another tab shows, or leaving the tab would drop the draft */}
          <TabsContent
            value={SETTINGS_TAB}
            forceMount
            className="data-[state=inactive]:hidden print:hidden"
          >
            {settings ? (
              <SettingsEditor
                // A draft belongs to one year, and to one read of it when it is read again
                key={`${year}:${editorRound}`}
                year={year}
                ownerId={ownerId}
                settings={settings}
                updatedAt={info.updatedAt ?? null}
                onReadStored={readStored}
                mergeRound={mergeRound}
                readingStored={readingStored !== null}
                readStoredError={error}
                templateNames={templateNames}
                onSaved={onSaved}
                onDirtyChange={setDirty}
                finalizedAt={finalizedAt ?? info.finalizedAt ?? null}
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

type StatementsReadProps = {
  read: StatementsDocumentRead;
  year: number;
  /** `stale`: the last read failed, and these are the statements of an earlier one */
  children: (
    statements: NonNullable<StatementsDocumentRead['statements']>,
    stale: boolean,
  ) => ReactElement;
};

/**
 * What a tab that shows the computed statements shows around them: the wait, the failure, and the
 * year the server built no document for. On screen only.
 */
function StatementsRead({ read, year, children }: StatementsReadProps): ReactElement {
  const { statements, fetching, error } = read;
  if (statements) {
    if (!error) {
      return children(statements, false);
    }
    // The last read failed. What is on screen is an earlier read: it is shown as such, and is
    // not to be printed or taken for the statements of now.
    return (
      <div className="flex flex-col gap-4 print:block">
        <Alert variant="destructive" className="print:hidden" data-testid="document-stale">
          <AlertTitle>{t('Could not read the financial statements again')}</AlertTitle>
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
        {children(statements, true)}
      </div>
    );
  }
  if (error) {
    return (
      <Alert variant="destructive" className="print:hidden" data-testid="document-error">
        <AlertTitle>{t('Could not load the financial statements')}</AlertTitle>
        <AlertDescription>{requestErrorMessage(error)}</AlertDescription>
      </Alert>
    );
  }
  if (statements === undefined || fetching) {
    return <AccounterBarSpinner />;
  }
  return (
    <Empty className="border print:hidden" data-testid="no-document">
      <EmptyHeader>
        <EmptyTitle>{t('There are no statements for {year} yet', { year })}</EmptyTitle>
        <EmptyDescription>
          {t('Start the settings of the year, and its statements are built from them.')}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
