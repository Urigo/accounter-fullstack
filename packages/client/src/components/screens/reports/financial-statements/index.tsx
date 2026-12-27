import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import {
  includeYears,
  listYearsLatestFirst,
  useBusinessYearRange,
} from '../../../../hooks/use-business-year-range.js';
import { useInitializeFinancialStatementsSettings } from '../../../../hooks/use-initialize-financial-statements-settings.js';
import { t } from '../../../../i18n/index.js';
import type { FinancialStatementsQuery } from '../../../../relay/__generated__/FinancialStatementsQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { ROUTES } from '../../../../router/routes.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '../../../ui/empty.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ui/tabs.js';
import { ReportControls } from '../tax-form-print-kit/index.js';
import { parseSettings } from './settings-draft.js';
import { SettingsEditor } from './settings-editor.js';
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
 * The tabs of the screen. The settings are the first; the document, the checks and finalizing
 * join them here, each with a value, a label and its content.
 */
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
 * The annual financial statements (דוחות כספיים) of a year: for now their settings, which say what
 * each statement row adds up from the year's dynamic report templates, the notes and who signs.
 * The year lives in the URL (`?year=`), so the annual audit can link to the year it closes; the
 * business is the active one.
 */
export function FinancialStatements(): ReactElement {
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
  const [{ data, fetching, error }] = useSectionQuery<FinancialStatementsQuery>(
    financialStatementsQuery,
    { year },
    { keepPreviousData: true, quiet: true, asAnswered: true },
  );
  // What the last save or start stored, which is newer than what the page read.
  const [stored, setStored] = useState<StatementsInfo | null>(null);
  const read = data?.financialStatementsSettings;
  // The previous result stays while another year loads: never show one year as another
  const info = stored?.year === year ? stored : read?.year === year ? read : undefined;
  const settings = useMemo(() => parseSettings(info?.settings), [info?.settings]);

  const { fetching: starting, initializeFinancialStatementsSettings } =
    useInitializeFinancialStatementsSettings();
  const start = useCallback(async () => {
    const started = await initializeFinancialStatementsSettings({ year });
    if (started) {
      setStored(started);
    }
  }, [initializeFinancialStatementsSettings, year]);

  const dirty = useRef(false);
  const onDirtyChange = useCallback((next: boolean) => {
    dirty.current = next;
  }, []);
  const selectYear = useCallback(
    (next: number) => {
      if (
        dirty.current &&
        !window.confirm(
          t('The settings have unsaved changes. Leave {year} without saving?', { year }),
        )
      ) {
        return;
      }
      dirty.current = false;
      navigate({ search: `?year=${next}` }, { replace: true });
    },
    [navigate, year],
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
    >
      <ReportControls year={year} onYearChange={selectYear} years={years}>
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
        <Alert data-testid="template-hint">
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
        <Alert variant="destructive" data-testid="statements-error">
          <AlertTitle>{t('Could not load the financial statements settings')}</AlertTitle>
          <AlertDescription>{requestErrorMessage(error)}</AlertDescription>
        </Alert>
      )}
      {!info && fetching && <AccounterBarSpinner />}

      {info && (
        <Tabs defaultValue={SETTINGS_TAB}>
          <TabsList>
            <TabsTrigger value={SETTINGS_TAB}>{t('Settings')}</TabsTrigger>
          </TabsList>
          <TabsContent value={SETTINGS_TAB}>
            {info.settings === null ? (
              <Empty className="border" data-testid="no-settings">
                <EmptyHeader>
                  <EmptyTitle>
                    {t('The statements of {year} have no settings yet', { year })}
                  </EmptyTitle>
                  <EmptyDescription>
                    {info.inheritFromYear == null
                      ? t(
                          'They will start from the standard layout of a small Israeli company. Rows are then linked to the template headings of the same name.',
                        )
                      : t(
                          'They will be copied from {fromYear}, with every note to be reviewed again. Rows are then linked to the template headings of the same name.',
                          { fromYear: info.inheritFromYear },
                        )}
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button
                    type="button"
                    disabled={starting}
                    data-testid="start-settings"
                    onClick={start}
                  >
                    {t('Start the settings')}
                  </Button>
                </EmptyContent>
              </Empty>
            ) : settings ? (
              <SettingsEditor
                // A draft belongs to one year
                key={year}
                year={year}
                settings={settings}
                templateNames={templateNames}
                onSaved={setStored}
                onDirtyChange={onDirtyChange}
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
