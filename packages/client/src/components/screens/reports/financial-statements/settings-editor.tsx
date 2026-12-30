import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import {
  isChangedSinceRead,
  useSaveFinancialStatementsSettings,
  type SaveFinancialStatementsSettingsResult,
} from '../../../../hooks/use-save-financial-statements-settings.js';
import {
  askToDiscardChanges,
  useUnsavedChangesGuard,
} from '../../../../hooks/use-unsaved-changes-guard.js';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { Spinner } from '../../../ui/spinner.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ui/tabs.js';
import { ReservedKeysContext, type ChangeSettings } from './fields.js';
import { MergedNotice } from './merged-notice.js';
import { NotesSection } from './notes-section.js';
import { PriorYearSection } from './prior-year-section.js';
import { RetainedEarningsSection } from './retained-earnings-section.js';
import {
  countFlags,
  findFlags,
  namedKeys,
  nodeOptions,
  parseSettings,
  refusalSentences,
  serializeSettings,
} from './settings-draft.js';
import { mergeSettings, type MergeConflict } from './settings-merge.js';
import type { StatementsSettings } from './settings-types.js';
import { SigningSection } from './signing-section.js';
import { useStatementTemplates } from './statement-templates.js';
import { StatementsSection } from './statements-section.js';
import { StructureDialog } from './structure-dialog.js';
import { TemplateReportLink } from './template-report-link.js';
import { WordingSection } from './wording-section.js';

/** What a save hands back: the year's settings as the server now holds them. */
export type SavedStatementsSettings = NonNullable<
  Extract<SaveFinancialStatementsSettingsResult, { refusal: null }>['saved']
>;

type Props = {
  year: number;
  /** The business whose statements these are, for the links to its dynamic report */
  ownerId?: string;
  /** The settings as last read or saved: what the draft starts from */
  settings: StatementsSettings;
  /** The dynamic report templates the year's statements are built from */
  templateNames: { balanceSheet: string | null; profitAndLoss: string | null };
  onSaved: (saved: SavedStatementsSettings) => void;
  /** Told whenever the draft starts or stops differing from what is saved */
  onDirtyChange?: (dirty: boolean) => void;
  /**
   * When the settings the draft starts from were last changed, as the server said it. Each save
   * sends it, so the server refuses a save over what someone else has saved since.
   */
  updatedAt: string | null;
  /**
   * Reads the year's settings again: what the person chooses when a save was refused because the
   * settings changed since they were read. With `keepDraft` the answer comes back in `settings`
   * and `updatedAt` with a new `mergeRound`, to be merged into the draft; without it the editor
   * opens anew on the answer, and the draft is dropped.
   */
  onReadStored: (options: { keepDraft: boolean }) => void;
  /** Goes up each time the stored settings were read to be merged into the draft */
  mergeRound?: number;
  /** The settings are being read again */
  readingStored?: boolean;
  /** Why they could not be read again */
  readStoredError?: Error;
  /** When the year was finalized; null for a year that has no final copy */
  finalizedAt?: string | null;
};

/**
 * The settings of a year's statements as a draft: every change stays in the browser until Save
 * sends the whole settings. What the server refuses is listed, a sentence per problem.
 */
export function SettingsEditor({
  year,
  ownerId,
  settings,
  templateNames,
  onSaved,
  onDirtyChange,
  updatedAt,
  onReadStored,
  mergeRound = 0,
  readingStored = false,
  readStoredError,
  finalizedAt = null,
}: Props): ReactElement {
  const [baseline, setBaseline] = useState(() => serializeSettings(settings));
  const [draft, setDraft] = useState(settings);
  const [refusal, setRefusal] = useState<string[]>([]);
  // The server's sentence when it refused a save over settings that changed since they were read
  const [conflict, setConflict] = useState<string | null>(null);
  // What the draft is a change of: the read it started from, then each save's own answer
  const [baseUpdatedAt, setBaseUpdatedAt] = useState(updatedAt);
  // What came in from someone else's save and was merged into the draft, until it is closed
  const [mergedIn, setMergedIn] = useState<MergeConflict[] | null>(null);
  const { fetching: saving, saveFinancialStatementsSettings } =
    useSaveFinancialStatementsSettings();
  const templates = useStatementTemplates(templateNames);

  // The stored settings were read for a merge: the draft takes what the other person changed, and
  // is from now on a change of what they saved. Nothing is sent until Save is pressed.
  const [mergedRound, setMergedRound] = useState(mergeRound);
  if (mergedRound !== mergeRound) {
    setMergedRound(mergeRound);
    const base = parseSettings(baseline);
    if (base) {
      const { merged, conflicts } = mergeSettings(base, draft, settings);
      setDraft(merged);
      setBaseline(serializeSettings(settings));
      setBaseUpdatedAt(updatedAt);
      setConflict(null);
      setMergedIn(shown => [...(shown ?? []), ...conflicts]);
    }
  }

  const dirty = useMemo(() => serializeSettings(draft) !== baseline, [draft, baseline]);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  // Leaving the screen with a draft that was not saved asks first: another page of the app, a
  // reload, a closed tab. Another year of this screen is asked about by the year picker.
  useUnsavedChangesGuard(
    dirty,
    t('The settings of {year} have unsaved changes. Discard them and leave?', { year }),
  );

  // The keys a new row or note must not take: every key the saved settings and the draft named
  // since the editor opened, so the key of a row that was removed does not come back on another.
  const [reservedKeys, setReservedKeys] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    const named = [...namedKeys(settings), ...namedKeys(draft)];
    setReservedKeys(reserved =>
      named.every(key => reserved.has(key)) ? reserved : new Set([...reserved, ...named]),
    );
  }, [settings, draft]);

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
    const sent = serializeSettings(draft);
    const result = await saveFinancialStatementsSettings({
      year,
      settings: sent,
      expectedUpdatedAt: baseUpdatedAt,
    });
    if (!result) {
      return;
    }
    if (result.refusal) {
      // Someone else's save is not a problem of these settings: it gets its own choice, and
      // the draft stays as it is. Nothing is sent again by itself.
      const sentences = result.refusal.flatMap(refusalSentences);
      setConflict(sentences.find(isChangedSinceRead) ?? null);
      setRefusal(sentences.filter(sentence => !isChangedSinceRead(sentence)));
      return;
    }
    setRefusal([]);
    setConflict(null);
    // A text of the other person's that gave way stays listed until it is closed
    setMergedIn(shown => (shown?.length ? shown : null));
    setBaseUpdatedAt(result.saved.updatedAt ?? null);
    const stored = parseSettings(result.saved.settings);
    if (stored) {
      // What was typed while the save was on its way stays, as changes not saved yet: the draft
      // becomes the server's copy only if it is still what was sent.
      setDraft(current => (serializeSettings(current) === sent ? stored : current));
      setBaseline(serializeSettings(stored));
    }
    onSaved(result.saved);
  }, [saveFinancialStatementsSettings, year, draft, baseUpdatedAt, onSaved]);

  const readStored = useCallback(async () => {
    const discard =
      !dirty ||
      (await askToDiscardChanges(
        t(
          'Reading the stored settings of {year} replaces what is on screen: your unsaved changes are lost. Read them?',
          { year },
        ),
      ));
    if (discard) {
      onReadStored({ keepDraft: false });
    }
  }, [dirty, onReadStored, year]);

  return (
    <ReservedKeysContext.Provider value={reservedKeys}>
      <div className="flex flex-col gap-4" data-testid="settings-editor">
        {finalizedAt && (
          <Alert data-testid="settings-finalized">
            <AlertDescription>
              {t(
                'The statements of {year} are finalized. The settings can still be changed: what is saved here shows in the draft as a difference from the final copy, until the year is finalized again.',
                { year },
              )}
            </AlertDescription>
          </Alert>
        )}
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

        {conflict && (
          <Alert variant="destructive" data-testid="save-conflict">
            <AlertTitle>{t('The settings were not saved')}</AlertTitle>
            <AlertDescription>
              <p>{serverText(conflict)}</p>
              <p>
                {t(
                  'Someone else, or another window, saved these settings after this page read them. Your changes are still here. Add the saved changes to yours, check the result and save again.',
                )}
              </p>
              {readStoredError && (
                <p data-testid="read-stored-error">{requestErrorMessage(readStoredError)}</p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={readingStored}
                  data-testid="merge-stored"
                  onClick={() => onReadStored({ keepDraft: true })}
                >
                  {readingStored && <Spinner />}
                  {t('Add the saved changes to mine')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readingStored}
                  data-testid="read-stored"
                  onClick={readStored}
                >
                  {t('Discard my changes')}
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}
        {mergedIn && (
          <MergedNotice
            conflicts={mergedIn}
            settings={draft}
            dirty={dirty}
            onClose={() => setMergedIn(null)}
          />
        )}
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
            <TemplateReportLink
              statement="balanceSheet"
              ownerId={ownerId}
              year={year}
              templateName={templateNames.balanceSheet}
            />
            <StatementsSection
              statement="balanceSheet"
              settings={draft}
              options={options.balanceSheet}
              flags={flags}
              onChange={change}
            />
          </TabsContent>
          <TabsContent value="profitAndLoss">
            <TemplateReportLink
              statement="profitAndLoss"
              ownerId={ownerId}
              year={year}
              templateName={templateNames.profitAndLoss}
            />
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
    </ReservedKeysContext.Provider>
  );
}
