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
  acquisitionErrorKey,
  acquisitionsNote,
  acquisitionToDraft,
  emptyAcquisition,
  MAX_ACQUISITION_YEAR,
  MAX_ACQUISITIONS,
  MIN_ACQUISITION_YEAR,
  rowsOnSwitchToList,
  unrelatedAbroadNote,
  type AcquisitionDraft,
  type AcquisitionsMode,
  type EffectivePartDInputs,
  type PartDInputsDraft,
} from './part-d-inputs.js';
import type { Tri } from './profile-forms.js';
import { TriControl } from './tri-control.js';

const MODES: readonly { mode: AcquisitionsMode; label: string }[] = [
  { mode: 'inherit', label: 'Inherit' },
  { mode: 'none', label: 'None from this year on' },
  { mode: 'list', label: 'List' },
];

type Props = {
  year: number;
  draft: PartDInputsDraft;
  onChange: (draft: PartDInputsDraft) => void;
  /** Errors by `unrelatedAbroad`, `acquisitions` and `acquisitions.<row>.<field>` */
  errors: Record<string, string>;
  /** The inputs in force for the year, with the year of each member */
  effective?: EffectivePartDInputs | null;
  /** Whether this year's profile stores the member itself (the inherited one is then not in force) */
  storesOwnUnrelated: boolean;
  storesOwnAcquisitions: boolean;
};

/**
 * The Part D inputs of the profile: whether R&D by an unrelated party abroad is qualifying
 * (inherit / yes / no) and the capitalised knowledge acquisitions of row 21. Each is inherited on
 * its own from the latest earlier year that states it; the list has a mode for "none from this
 * year on" (an empty list stops the inheritance) next to "inherit" and the list itself.
 */
export function PartDInputsEditor({
  year,
  draft,
  onChange,
  errors,
  effective,
  storesOwnUnrelated,
  storesOwnAcquisitions,
}: Props): ReactElement {
  const set = (patch: Partial<PartDInputsDraft>) => onChange({ ...draft, ...patch });
  const setRow = (index: number, patch: Partial<AcquisitionDraft>) =>
    set({
      acquisitions: draft.acquisitions.map((row, at) =>
        at === index ? { ...row, ...patch } : row,
      ),
    });
  const inheritedList = effective?.knowledgeAcquisitions ?? [];

  return (
    <div className="space-y-5" data-testid="part-d-inputs">
      <div className="space-y-1.5" data-testid="field-partDInputs.unrelatedAbroad">
        <Label>R&amp;D by an unrelated party abroad is qualifying</Label>
        <div>
          <TriControl
            label="R&D by an unrelated party abroad is qualifying"
            unsetLabel="Inherit"
            value={draft.unrelatedAbroad}
            onChange={(value: Tri) => set({ unrelatedAbroad: value })}
          />
        </div>
        <p className="text-xs text-muted-foreground" data-testid="unrelated-abroad-note">
          {draft.unrelatedAbroad === ''
            ? storesOwnUnrelated
              ? `Saving as Inherit removes ${year}’s answer: an earlier year’s applies again, or the default (yes).`
              : unrelatedAbroadNote(effective)
            : `Saved for ${year} and for the years after it that inherit.`}
        </p>
      </div>

      <div className="space-y-2" data-testid="field-partDInputs.acquisitions">
        <Label>Knowledge acquisitions (row 21)</Label>
        <p className="text-xs text-muted-foreground">
          Acquisitions that were capitalised, so are not in the R&amp;D ledger. The list is kept as
          a whole: a year that saves one replaces the earlier year’s list from then on.
        </p>
        <div
          role="radiogroup"
          aria-label="Knowledge acquisitions"
          className="inline-flex rounded-lg bg-gray-100 p-1 dark:bg-gray-800"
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
                  ? 'bg-white text-gray-950 shadow-sm dark:bg-gray-950 dark:text-gray-50'
                  : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {draft.acquisitionsMode === 'inherit' && (
          <p className="text-xs text-muted-foreground" data-testid="acquisitions-note">
            {storesOwnAcquisitions
              ? `Saving as Inherit removes ${year}’s list: the latest earlier year’s list applies again.`
              : acquisitionsNote(effective)}
          </p>
        )}
        {draft.acquisitionsMode === 'none' && (
          <p className="text-xs text-muted-foreground" data-testid="acquisitions-note">
            No acquisitions from {year} on. An earlier year’s list stops applying.
          </p>
        )}

        {draft.acquisitionsMode === 'list' && (
          <div className="space-y-3" data-testid="acquisitions-list">
            {errors.acquisitions && (
              <p role="alert" className="text-xs text-red-600">
                {errors.acquisitions}
              </p>
            )}
            {!storesOwnAcquisitions && inheritedList.length > 0 && (
              <p
                className="text-xs text-muted-foreground"
                data-testid="acquisitions-prefilled-note"
              >
                The list starts as the one in force
                {effective?.knowledgeAcquisitionsYear
                  ? ` (from ${effective.knowledgeAcquisitionsYear})`
                  : ''}
                : edit it, or start empty.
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
                  Acquisition {index + 1}
                </legend>
                <div className="space-y-1 sm:col-span-6">
                  <Label htmlFor={`acq-${index}-description`}>Description</Label>
                  <Input
                    id={`acq-${index}-description`}
                    dir="auto"
                    value={row.description}
                    onChange={event => setRow(index, { description: event.target.value })}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor={`acq-${index}-year`}>Year of acquisition</Label>
                  <Input
                    id={`acq-${index}-year`}
                    inputMode="numeric"
                    dir="ltr"
                    placeholder={`${MIN_ACQUISITION_YEAR} to ${MAX_ACQUISITION_YEAR}`}
                    aria-invalid={errors[acquisitionErrorKey(index, 'year')] ? true : undefined}
                    value={row.year}
                    onChange={event => setRow(index, { year: event.target.value })}
                  />
                  {errors[acquisitionErrorKey(index, 'year')] && (
                    <p role="alert" className="text-xs text-red-600">
                      {errors[acquisitionErrorKey(index, 'year')]}
                    </p>
                  )}
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor={`acq-${index}-amount`}>Amount (NIS)</Label>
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
                      {errors[acquisitionErrorKey(index, 'amount')]}
                    </p>
                  )}
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor={`acq-${index}-location`}>Seller’s R&amp;D done</Label>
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
                      <SelectItem value="ISRAEL">In Israel</SelectItem>
                      <SelectItem value="ABROAD">Abroad</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center gap-2 sm:col-span-4">
                  <Checkbox
                    id={`acq-${index}-qualifying`}
                    checked={row.qualifying}
                    onCheckedChange={checked => setRow(index, { qualifying: checked === true })}
                  />
                  <Label htmlFor={`acq-${index}-qualifying`}>
                    Qualifying (regulation 4 or 7 applies)
                  </Label>
                </div>
                <div className="flex justify-end sm:col-span-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove acquisition ${index + 1}`}
                    onClick={() =>
                      set({ acquisitions: draft.acquisitions.filter((_, at) => at !== index) })
                    }
                  >
                    <Trash2 className="size-4" />
                    Remove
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
                Add acquisition
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="start-empty-acquisitions"
                onClick={() => set({ acquisitions: [emptyAcquisition()] })}
              >
                Start empty
              </Button>
              {inheritedList.length > 0 && !storesOwnAcquisitions && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="copy-inherited-acquisitions"
                  onClick={() => set({ acquisitions: inheritedList.map(acquisitionToDraft) })}
                >
                  Copy the list in force ({effective?.knowledgeAcquisitionsYear})
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
