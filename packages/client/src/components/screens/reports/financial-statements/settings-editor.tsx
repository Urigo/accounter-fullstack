import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import {
  useSaveFinancialStatementsSettings,
  type SaveFinancialStatementsSettingsResult,
} from '../../../../hooks/use-save-financial-statements-settings.js';
import { t } from '../../../../i18n/index.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { Spinner } from '../../../ui/spinner.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ui/tabs.js';
import type { ChangeSettings } from './fields.js';
import { NotesSection } from './notes-section.js';
import { PriorYearSection } from './prior-year-section.js';
import { RetainedEarningsSection } from './retained-earnings-section.js';
import {
  countFlags,
  findFlags,
  nodeOptions,
  parseSettings,
  refusalSentences,
  serializeSettings,
} from './settings-draft.js';
import type { StatementsSettings } from './settings-types.js';
import { SigningSection } from './signing-section.js';
import { useStatementTemplates } from './statement-templates.js';
import { StatementsSection } from './statements-section.js';
import { StructureDialog } from './structure-dialog.js';
import { WordingSection } from './wording-section.js';

/** What a save hands back: the year's settings as the server now holds them. */
export type SavedStatementsSettings = NonNullable<
  Extract<SaveFinancialStatementsSettingsResult, { refusal: null }>['saved']
>;

type Props = {
  year: number;
  /** The settings as last read or saved: what the draft starts from */
  settings: StatementsSettings;
  /** The dynamic report templates the year's statements are built from */
  templateNames: { balanceSheet: string | null; profitAndLoss: string | null };
  onSaved: (saved: SavedStatementsSettings) => void;
  /** Told whenever the draft starts or stops differing from what is saved */
  onDirtyChange?: (dirty: boolean) => void;
};

/**
 * The settings of a year's statements as a draft: every change stays in the browser until Save
 * sends the whole settings. What the server refuses is listed, a sentence per problem.
 */
export function SettingsEditor({
  year,
  settings,
  templateNames,
  onSaved,
  onDirtyChange,
}: Props): ReactElement {
  const [baseline, setBaseline] = useState(() => serializeSettings(settings));
  const [draft, setDraft] = useState(settings);
  const [refusal, setRefusal] = useState<string[]>([]);
  const { fetching: saving, saveFinancialStatementsSettings } =
    useSaveFinancialStatementsSettings();
  const templates = useStatementTemplates(templateNames);

  const dirty = useMemo(() => serializeSettings(draft) !== baseline, [draft, baseline]);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  // Leaving the page with a draft that was not saved: the browser asks first.
  useEffect(() => {
    if (!dirty) {
      return;
    }
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  const change = useCallback<ChangeSettings>(update => setDraft(update), []);

  const options = useMemo(
    () => ({
      balanceSheet: templates.nodes.balanceSheet ? nodeOptions(templates.nodes.balanceSheet) : null,
      profitAndLoss: templates.nodes.profitAndLoss
        ? nodeOptions(templates.nodes.profitAndLoss)
        : null,
    }),
    [templates.nodes],
  );
  const flags = useMemo(() => findFlags(draft, templates.nodes), [draft, templates.nodes]);
  const flagCounts = countFlags(flags);

  const save = useCallback(async () => {
    const result = await saveFinancialStatementsSettings({
      year,
      settings: serializeSettings(draft),
    });
    if (!result) {
      return;
    }
    if (result.refusal) {
      setRefusal(result.refusal.flatMap(refusalSentences));
      return;
    }
    setRefusal([]);
    const stored = parseSettings(result.saved.settings);
    if (stored) {
      setDraft(stored);
      setBaseline(serializeSettings(stored));
    }
    onSaved(result.saved);
  }, [saveFinancialStatementsSettings, year, draft, onSaved]);

  return (
    <div className="flex flex-col gap-4" data-testid="settings-editor">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-xl border bg-white p-3 shadow-sm">
        <Button
          type="button"
          disabled={!dirty || saving}
          data-testid="save-settings"
          onClick={save}
        >
          {saving && <Spinner />}
          {t('Save')}
        </Button>
        <StructureDialog settings={draft} onApply={setDraft} />
        {dirty ? (
          <Badge
            variant="outline"
            className="border-amber-400 text-amber-800"
            data-testid="unsaved"
          >
            {t('Unsaved changes')}
          </Badge>
        ) : (
          <span className="text-sm text-gray-500" data-testid="all-saved">
            {t('All changes saved')}
          </span>
        )}
        <span className="ms-auto flex flex-wrap gap-2 text-sm" data-testid="flag-counts">
          {flagCounts.unlinked > 0 && (
            <span className="text-amber-800">
              {flagCounts.unlinked === 1
                ? t('1 row is not linked')
                : t('{count} rows are not linked', { count: flagCounts.unlinked })}
            </span>
          )}
          {flagCounts.missing > 0 && (
            <span className="text-red-700">
              {flagCounts.missing === 1
                ? t('1 row links to something the template no longer has')
                : t('{count} rows link to something the template no longer has', {
                    count: flagCounts.missing,
                  })}
            </span>
          )}
        </span>
      </div>

      {refusal.length > 0 && (
        <Alert variant="destructive" data-testid="save-refusal">
          <AlertTitle>{t('The settings were not saved')}</AlertTitle>
          <AlertDescription>
            <ul className="list-disc ps-5">
              {refusal.map(sentence => (
                <li key={sentence}>{sentence}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {templates.error && (
        <Alert variant="destructive" data-testid="templates-error">
          <AlertTitle>{t('Could not load the dynamic report templates')}</AlertTitle>
          <AlertDescription>{requestErrorMessage(templates.error)}</AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="balanceSheet">
        <TabsList>
          <TabsTrigger value="balanceSheet">{t('Balance sheet')}</TabsTrigger>
          <TabsTrigger value="profitAndLoss">{t('Profit and loss')}</TabsTrigger>
          <TabsTrigger value="retainedEarnings">{t('Retained earnings')}</TabsTrigger>
          <TabsTrigger value="notes">{t('Notes')}</TabsTrigger>
          <TabsTrigger value="priorYear">{t('Prior year')}</TabsTrigger>
          <TabsTrigger value="wording">{t('Wording')}</TabsTrigger>
          <TabsTrigger value="signing">{t('Signing')}</TabsTrigger>
        </TabsList>
        <TabsContent value="balanceSheet">
          <StatementsSection
            statement="balanceSheet"
            settings={draft}
            options={options.balanceSheet}
            flags={flags}
            onChange={change}
          />
        </TabsContent>
        <TabsContent value="profitAndLoss">
          <StatementsSection
            statement="profitAndLoss"
            settings={draft}
            options={options.profitAndLoss}
            flags={flags}
            onChange={change}
          />
        </TabsContent>
        <TabsContent value="retainedEarnings">
          <RetainedEarningsSection
            settings={draft}
            balanceSheetOptions={options.balanceSheet}
            onChange={change}
          />
        </TabsContent>
        <TabsContent value="notes">
          <NotesSection settings={draft} onChange={change} />
        </TabsContent>
        <TabsContent value="priorYear">
          <PriorYearSection settings={draft} onChange={change} />
        </TabsContent>
        <TabsContent value="wording">
          <WordingSection settings={draft} onChange={change} />
        </TabsContent>
        <TabsContent value="signing">
          <SigningSection settings={draft} onChange={change} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
