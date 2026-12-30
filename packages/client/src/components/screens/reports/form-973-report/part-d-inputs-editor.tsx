import type { ReactElement } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { cn } from '../../../../lib/utils.js';
import { Button } from '../../../ui/button.js';
import { Checkbox } from '../../../ui/checkbox.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import {
  translateMessage,
  useProfileLabels,
  type LabelKey,
  type Message,
  type ReportLang,
} from './i18n.js';
import {
  acquisitionErrorKey,
  acquisitionsNote,
  acquisitionToDraft,
  emptyAcquisition,
  MAX_ACQUISITION_YEAR,
  MAX_ACQUISITIONS,
  MIN_ACQUISITION_YEAR,
  rowsOnSwitchToList,
  toolsNote,
  toolsOnSwitchToList,
  toolsOptions,
  unrelatedAbroadNote,
  type AcquisitionDraft,
  type AcquisitionsMode,
  type EffectivePartDInputs,
  type PartDInputsDraft,
  type RndTaxCategoryOption,
} from './part-d-inputs.js';
import type { Tri } from './profile-forms.js';
import { TriControl } from './tri-control.js';

const MODES: readonly { mode: AcquisitionsMode; label: LabelKey }[] = [
  { mode: 'inherit', label: 'inherit' },
  { mode: 'none', label: 'modeNone' },
  { mode: 'list', label: 'modeList' },
];

type Props = {
  year: number;
  draft: PartDInputsDraft;
  onChange: (draft: PartDInputsDraft) => void;
  /** Errors by `unrelatedAbroad`, `tools`, `acquisitions` and `acquisitions.<row>.<field>` */
  errors: Record<string, Message>;
  /** The inputs in force for the year, with the year of each member */
  effective?: EffectivePartDInputs | null;
  /** Whether this year's profile stores the member itself (the inherited one is then not in force) */
  storesOwnUnrelated: boolean;
  storesOwnAcquisitions: boolean;
  storesOwnTools: boolean;
  /** The R&D tax categories of the books, which the tools list chooses from */
  rndTaxCategories?: readonly RndTaxCategoryOption[];
  /** The language of the labels (English when absent) */
  lang?: ReportLang;
};

/**
 * The Part D inputs of the profile: whether R&D by an unrelated party abroad is qualifying
 * (inherit / yes / no), the tax categories of R&D tools used in Israel (their R&D is the
 * enterprise's own in Israel whatever the vendor's country) and the capitalised knowledge
 * acquisitions of row 21. Each is inherited on its own from the latest earlier year that states
 * it; a list has a mode for "none from this year on" (an empty list stops the inheritance) next
 * to "inherit" and the list itself.
 */
export function PartDInputsEditor({
  year,
  draft,
  onChange,
  errors,
  effective,
  storesOwnUnrelated,
  storesOwnAcquisitions,
  storesOwnTools,
  rndTaxCategories = [],
  lang = 'en',
}: Props): ReactElement {
  const t = useProfileLabels(lang);
  const errorText = (key: string): string | undefined =>
    errors[key] ? translateMessage(lang, errors[key]) : undefined;
  const set = (patch: Partial<PartDInputsDraft>) => onChange({ ...draft, ...patch });
  const setRow = (index: number, patch: Partial<AcquisitionDraft>) =>
    set({
      acquisitions: draft.acquisitions.map((row, at) =>
        at === index ? { ...row, ...patch } : row,
      ),
    });
  const inheritedList = effective?.knowledgeAcquisitions ?? [];
  const toolOptions = toolsOptions(rndTaxCategories, draft, effective);

  return (
    <div className="space-y-5" data-testid="part-d-inputs">
      <div className="space-y-1.5" data-testid="field-partDInputs.unrelatedAbroad">
        <Label>{t('unrelatedAbroad')}</Label>
        <div>
          <TriControl
            label={t('unrelatedAbroad')}
            unsetLabel="inherit"
            lang={lang}
            value={draft.unrelatedAbroad}
            onChange={(value: Tri) => set({ unrelatedAbroad: value })}
          />
        </div>
        <p className="text-xs text-muted-foreground" data-testid="unrelated-abroad-note">
          {draft.unrelatedAbroad === ''
            ? storesOwnUnrelated
              ? t('unrelatedAbroadRemoves', { year })
              : translateMessage(lang, unrelatedAbroadNote(effective))
            : t('savedForYear', { year })}
        </p>
      </div>

      <div className="space-y-2" data-testid="field-partDInputs.tools">
        <Label>{t('toolsInIsrael')}</Label>
        <p className="text-xs text-muted-foreground">{t('toolsInIsraelHint')}</p>
        <div
          role="radiogroup"
          aria-label={t('toolsInIsraelGroup')}
          className="inline-flex rounded-lg bg-gray-100 p-1 "
        >
          {MODES.map(({ mode, label }) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={draft.toolsMode === mode}
              onClick={() =>
                // switching to the list with nothing ticked starts from the list in force
                set({
                  toolsMode: mode,
                  ...(mode === 'list' ? { tools: toolsOnSwitchToList(draft, effective) } : {}),
                })
              }
              className={cn(
                'rounded-md px-3 py-1 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                draft.toolsMode === mode
                  ? 'bg-white text-gray-950 shadow-sm '
                  : 'text-gray-500 hover:text-gray-900 ',
              )}
            >
              {t(label)}
            </button>
          ))}
        </div>
        {draft.toolsMode === 'inherit' && (
          <p className="text-xs text-muted-foreground" data-testid="tools-note">
            {storesOwnTools
              ? t('toolsRemoves', { year })
              : translateMessage(lang, toolsNote(effective))}
          </p>
        )}
        {draft.toolsMode === 'none' && (
          <p className="text-xs text-muted-foreground" data-testid="tools-note">
            {t('toolsNoneFrom', { year })}
          </p>
        )}
        {draft.toolsMode === 'list' && (
          <div className="space-y-2" data-testid="tools-list">
            {errors.tools && (
              <p role="alert" className="text-xs text-red-600">
                {errorText('tools')}
              </p>
            )}
            {toolOptions.length === 0 && (
              <p className="text-xs text-muted-foreground">{t('toolsNoCategories')}</p>
            )}
            {toolOptions.map(option => (
              <div key={option.id} className="flex items-center gap-2">
                <Checkbox
                  id={`tools-${option.id}`}
                  data-testid={`tools-option-${option.id}`}
                  checked={draft.tools.includes(option.id)}
                  onCheckedChange={checked =>
                    set({
                      tools:
                        checked === true
                          ? [...draft.tools.filter(id => id !== option.id), option.id]
                          : draft.tools.filter(id => id !== option.id),
                    })
                  }
                />
                <Label htmlFor={`tools-${option.id}`} className="font-normal">
                  <span dir="auto">
                    {option.name ?? t('toolsUnknownCategory', { id: option.id })}
                  </span>
                </Label>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2" data-testid="field-partDInputs.acquisitions">
        <Label>{t('knowledgeAcquisitionsRow')}</Label>
        <p className="text-xs text-muted-foreground">{t('knowledgeAcquisitionsHint')}</p>
        <div
          role="radiogroup"
          aria-label={t('knowledgeAcquisitions')}
          className="inline-flex rounded-lg bg-gray-100 p-1 "
        >
          {MODES.map(({ mode, label }) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={draft.acquisitionsMode === mode}
              onClick={() => {
                // switching to the list with no rows of its own starts from the list in force
                set({
                  acquisitionsMode: mode,
                  ...(mode === 'list' && draft.acquisitions.length === 0
                    ? { acquisitions: rowsOnSwitchToList(draft, effective) }
                    : {}),
                });
              }}
              className={cn(
                'rounded-md px-3 py-1 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                draft.acquisitionsMode === mode
                  ? 'bg-white text-gray-950 shadow-sm '
                  : 'text-gray-500 hover:text-gray-900 ',
              )}
            >
              {t(label)}
            </button>
          ))}
        </div>

        {draft.acquisitionsMode === 'inherit' && (
          <p className="text-xs text-muted-foreground" data-testid="acquisitions-note">
            {storesOwnAcquisitions
              ? t('acquisitionsRemoves', { year })
              : translateMessage(lang, acquisitionsNote(effective))}
          </p>
        )}
        {draft.acquisitionsMode === 'none' && (
          <p className="text-xs text-muted-foreground" data-testid="acquisitions-note">
            {t('acquisitionsNoneFrom', { year })}
          </p>
        )}

        {draft.acquisitionsMode === 'list' && (
          <div className="space-y-3" data-testid="acquisitions-list">
            {errors.acquisitions && (
              <p role="alert" className="text-xs text-red-600">
                {errorText('acquisitions')}
              </p>
            )}
            {!storesOwnAcquisitions && inheritedList.length > 0 && (
              <p
                className="text-xs text-muted-foreground"
                data-testid="acquisitions-prefilled-note"
              >
                {effective?.knowledgeAcquisitionsYear
                  ? t('acquisitionsPrefilled', { year: effective.knowledgeAcquisitionsYear })
                  : t('acquisitionsPrefilledNoYear')}
              </p>
            )}
            {draft.acquisitions.map((row, index) => (
              <fieldset
                // rows have no id of their own: the position is the identity
                key={index}
                className="grid grid-cols-1 gap-3 rounded-md border p-3 sm:grid-cols-6"
                data-testid={`acquisition-${index}`}
              >
                <legend className="px-1 text-xs text-muted-foreground">
                  {t('acquisitionN', { n: index + 1 })}
                </legend>
                <div className="space-y-1 sm:col-span-6">
                  <Label htmlFor={`acq-${index}-description`}>{t('acquisitionDescription')}</Label>
                  <Input
                    id={`acq-${index}-description`}
                    dir="auto"
                    value={row.description}
                    onChange={event => setRow(index, { description: event.target.value })}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor={`acq-${index}-year`}>{t('acquisitionYear')}</Label>
                  <Input
                    id={`acq-${index}-year`}
                    inputMode="numeric"
                    dir="ltr"
                    placeholder={t('acquisitionYearPlaceholder', {
                      min: MIN_ACQUISITION_YEAR,
                      max: MAX_ACQUISITION_YEAR,
                    })}
                    aria-invalid={errors[acquisitionErrorKey(index, 'year')] ? true : undefined}
                    value={row.year}
                    onChange={event => setRow(index, { year: event.target.value })}
                  />
                  {errors[acquisitionErrorKey(index, 'year')] && (
                    <p role="alert" className="text-xs text-red-600">
                      {errorText(acquisitionErrorKey(index, 'year'))}
                    </p>
                  )}
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor={`acq-${index}-amount`}>{t('acquisitionAmount')}</Label>
                  <Input
                    id={`acq-${index}-amount`}
                    inputMode="decimal"
                    dir="ltr"
                    aria-invalid={errors[acquisitionErrorKey(index, 'amount')] ? true : undefined}
                    value={row.amount}
                    onChange={event => setRow(index, { amount: event.target.value })}
                  />
                  {errors[acquisitionErrorKey(index, 'amount')] && (
                    <p role="alert" className="text-xs text-red-600">
                      {errorText(acquisitionErrorKey(index, 'amount'))}
                    </p>
                  )}
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor={`acq-${index}-location`}>{t('acquisitionLocation')}</Label>
                  <Select
                    value={row.location}
                    onValueChange={value =>
                      setRow(index, { location: value === 'ABROAD' ? 'ABROAD' : 'ISRAEL' })
                    }
                  >
                    <SelectTrigger id={`acq-${index}-location`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ISRAEL">{t('inIsrael')}</SelectItem>
                      <SelectItem value="ABROAD">{t('abroad')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center gap-2 sm:col-span-4">
                  <Checkbox
                    id={`acq-${index}-qualifying`}
                    checked={row.qualifying}
                    onCheckedChange={checked => setRow(index, { qualifying: checked === true })}
                  />
                  <Label htmlFor={`acq-${index}-qualifying`}>{t('acquisitionQualifying')}</Label>
                </div>
                <div className="flex justify-end sm:col-span-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t('removeAcquisition', { n: index + 1 })}
                    onClick={() =>
                      set({ acquisitions: draft.acquisitions.filter((_, at) => at !== index) })
                    }
                  >
                    <Trash2 className="size-4" />
                    {t('remove')}
                  </Button>
                </div>
              </fieldset>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={draft.acquisitions.length >= MAX_ACQUISITIONS}
                onClick={() => set({ acquisitions: [...draft.acquisitions, emptyAcquisition()] })}
              >
                <Plus className="size-4" />
                {t('addAcquisition')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="start-empty-acquisitions"
                onClick={() => set({ acquisitions: [emptyAcquisition()] })}
              >
                {t('startEmpty')}
              </Button>
              {inheritedList.length > 0 && !storesOwnAcquisitions && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="copy-inherited-acquisitions"
                  onClick={() => set({ acquisitions: inheritedList.map(acquisitionToDraft) })}
                >
                  {t('copyInForce', { year: effective?.knowledgeAcquisitionsYear ?? '' })}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
