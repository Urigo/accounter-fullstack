import { useMemo, useState, type ReactElement } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { Report973ProfileInput } from '../../../../gql/graphql.js';
import { Button } from '../../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../ui/dialog.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import type { CellOverrideValue } from './helpers.js';
import { PartDInputsEditor } from './part-d-inputs-editor.js';
import {
  partDInputsChanged,
  partDInputsToDraft,
  partDInputsToInput,
  type EffectivePartDInputs,
  type StoredPartDInputs,
} from './part-d-inputs.js';
import {
  draftToInput,
  hasChanges,
  PROFILE_BLOCKS,
  profileToDraft,
  type ProfileBlockKey,
  type ProfileData,
  type ProfileField,
} from './profile-forms.js';
import { TriControl } from './tri-control.js';

function FieldControl({
  id,
  field,
  value,
  error,
  onChange,
}: {
  id: string;
  field: ProfileField;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <div className="space-y-1.5" data-testid={`field-${id}`}>
      <Label htmlFor={id}>{field.label}</Label>
      {field.kind === 'tri' ? (
        <div>
          <TriControl label={field.label} value={value} onChange={onChange} />
        </div>
      ) : (
        <Input
          id={id}
          type={field.kind === 'date' ? 'date' : 'text'}
          inputMode={field.kind === 'number' ? 'decimal' : undefined}
          dir={field.kind === 'text' ? 'auto' : 'ltr'}
          aria-invalid={error ? true : undefined}
          value={value}
          onChange={event => onChange(event.target.value)}
        />
      )}
      {field.hint && !error && <p className="text-xs text-muted-foreground">{field.hint}</p>}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

/** The baseline an inheriting year uses: the figures and the year of the profile that holds them */
export type InheritedBaseline = {
  sourceYear: number;
  values: NonNullable<ProfileData['partEBaseline']>;
};

type FormProps = {
  /** The stored profile of the year */
  profile: ProfileData & { partDInputs?: StoredPartDInputs };
  /** The Part D inputs in force for the year, each with the year it comes from */
  effectivePartDInputs?: EffectivePartDInputs | null;
  /**
   * The Part E baseline in force, when it comes from an earlier year's profile (this year has none
   * of its own). Its figures fill the baseline section, so that editing one of them and saving
   * keeps the rest; the section counts as unchanged, and is not sent, until a figure is edited.
   */
  effectiveBaseline?: InheritedBaseline | null;
  year: number;
  saving: boolean;
  /** Called with the blocks that changed; the editor stays open until the caller closes it */
  onSave: (input: Report973ProfileInput) => void;
  onCancel: () => void;
  /** Overrides saved under an ID the form no longer has, each with a way to remove it */
  staleOverrides?: readonly CellOverrideValue[];
  onRemoveOverride?: (cellId: string) => void;
};

/** The overrides that match no cell of the form: nothing on the sheet shows or clears them */
function StaleOverrides({
  overrides,
  saving,
  onRemove,
}: {
  overrides: readonly CellOverrideValue[];
  saving: boolean;
  onRemove: (cellId: string) => void;
}): ReactElement {
  return (
    <fieldset
      className="space-y-2 border-t pt-4"
      data-testid="stale-overrides"
      aria-label="Overrides that match no cell"
    >
      <legend className="font-semibold">Overrides that match no cell</legend>
      <p className="text-sm text-muted-foreground">
        These were saved under a cell ID the form does not have, so they change nothing. Remove
        them.
      </p>
      <ul className="space-y-1">
        {overrides.map(override => (
          <li
            key={override.cellId}
            className="flex items-center justify-between gap-2 text-sm"
            data-testid={`stale-override-${override.cellId}`}
          >
            <span dir="ltr">
              {override.cellId}: {override.numberValue ?? override.textValue}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              aria-label={`Remove override ${override.cellId}`}
              onClick={() => onRemove(override.cellId)}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

/**
 * The profile blocks of a tax year as one form: group figures, the Part E baseline, field 5 and
 * field 7, the declaration and the Part F attribution. Save sends only the blocks that changed:
 * an unchanged block is omitted (the server keeps it), a changed block is sent whole, and a block
 * with every field emptied is sent as `null` (the server clears it). A year that inherits its
 * baseline shows the inherited figures in that block: leaving them alone sends nothing (the year
 * keeps following the source year), and editing any one of them sends all four for this year.
 * Emptying all four there is no change either: there is no own baseline to clear.
 * The Part D inputs (whether R&D by an unrelated party abroad is qualifying, and the knowledge
 * acquisitions of row 21) are one block too, but each member inherits on its own: "Inherit" leaves
 * the member out, an empty acquisitions list means none from this year on, and a block with both
 * members inheriting is sent as `null` (the year stores nothing). The classification overrides are
 * edited in the table under the sheet, not here.
 * The per-cell overrides are edited on the sheet itself and are not touched here.
 */
export function ProfileEditorForm({
  profile,
  effectivePartDInputs,
  effectiveBaseline,
  year,
  saving,
  onSave,
  onCancel,
  staleOverrides = [],
  onRemoveOverride,
}: FormProps): ReactElement {
  // an inheriting year starts from the inherited figures: a baseline is saved as a whole block, so
  // a draft that began empty would store only the figures typed and lose the inherited rest
  const initial = useMemo(
    () =>
      profileToDraft(
        effectiveBaseline && !profile.partEBaseline
          ? { ...profile, partEBaseline: effectiveBaseline.values }
          : profile,
      ),
    [profile, effectiveBaseline],
  );
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Part D's inputs are inherited member by member, so they have an editor of their own
  const initialPartD = useMemo(() => partDInputsToDraft(profile.partDInputs), [profile]);
  const [partD, setPartD] = useState(initialPartD);
  const [partDErrors, setPartDErrors] = useState<Record<string, string>>({});
  const partDChanged = partDInputsChanged(partD, initialPartD);

  const setField = (block: ProfileBlockKey, field: string, value: string) => {
    setDraft(current => ({ ...current, [block]: { ...current[block], [field]: value } }));
    setErrors(({ [`${block}.${field}`]: _cleared, ...rest }) => rest);
  };

  // an invalid entry is a change too: Save then reports what is wrong
  const parsed = draftToInput(draft, initial);
  // Emptying every inherited figure clears nothing: there is no baseline of this year's own to
  // clear, so the year keeps inheriting. Not a change, rather than a save that does nothing
  const inheriting = !!effectiveBaseline && !profile.partEBaseline;
  if (parsed.ok && inheriting && parsed.input.partEBaseline === null) {
    delete parsed.input.partEBaseline;
  }
  const dirty = !parsed.ok || hasChanges(parsed.input) || partDChanged;

  const submit = () => {
    const partDResult = partDChanged ? partDInputsToInput(partD) : null;
    if (!parsed.ok || (partDResult && !partDResult.ok)) {
      setErrors(parsed.ok ? {} : parsed.errors);
      setPartDErrors(partDResult && !partDResult.ok ? partDResult.errors : {});
      return;
    }
    setErrors({});
    setPartDErrors({});
    const input: Report973ProfileInput = { ...parsed.input };
    if (partDResult?.ok) {
      input.partDInputs = partDResult.input;
    }
    if (hasChanges(input)) {
      onSave(input);
    }
  };

  return (
    <form
      aria-label={`Form 973 profile ${year}`}
      data-testid="profile-editor-form"
      onSubmit={event => {
        event.preventDefault();
        submit();
      }}
      className="space-y-5"
    >
      {PROFILE_BLOCKS.map(block => (
        <fieldset
          key={block.key}
          disabled={saving}
          className="space-y-3 border-t pt-4 first:border-t-0 first:pt-0"
          data-testid={`block-${block.key}`}
        >
          <legend className="font-semibold">{block.title}</legend>
          <p className="text-sm text-muted-foreground">{block.description}</p>
          {block.key === 'partEBaseline' && effectiveBaseline && (
            <p className="text-sm text-amber-700" data-testid="effective-baseline">
              This year has no baseline of its own. The figures below are inherited from{' '}
              {effectiveBaseline.sourceYear} and follow any change made there. Saving this section
              stores all four figures for {year}, and for the years after it that inherit, in place
              of the {effectiveBaseline.sourceYear} ones. To stop inheriting, clear the baseline in{' '}
              {effectiveBaseline.sourceYear}.
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {block.fields.map(field => (
              <FieldControl
                key={field.name}
                id={`${block.key}.${field.name}`}
                field={field}
                value={draft[block.key][field.name] ?? ''}
                error={errors[`${block.key}.${field.name}`]}
                onChange={value => setField(block.key, field.name, value)}
              />
            ))}
          </div>
        </fieldset>
      ))}
      <fieldset
        disabled={saving}
        className="space-y-3 border-t pt-4"
        data-testid="block-partDInputs"
      >
        <legend className="font-semibold">Part D inputs</legend>
        <p className="text-sm text-muted-foreground">
          R&amp;D that the books cannot tell. Part D counts the R&amp;D of every year since the
          asset’s development began, so each answer applies to the years after this one until a
          later year states its own.
        </p>
        <PartDInputsEditor
          year={year}
          draft={partD}
          onChange={next => {
            setPartD(next);
            setPartDErrors({});
          }}
          errors={partDErrors}
          effective={effectivePartDInputs}
          storesOwnUnrelated={profile.partDInputs?.unrelatedAbroadQualifying != null}
          storesOwnAcquisitions={profile.partDInputs?.knowledgeAcquisitions != null}
        />
      </fieldset>
      {staleOverrides.length > 0 && onRemoveOverride && (
        <StaleOverrides overrides={staleOverrides} saving={saving} onRemove={onRemoveOverride} />
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving || !dirty}>
          Save profile
        </Button>
      </div>
    </form>
  );
}

type DialogProps = {
  year: number;
  /** Null while the profile loads */
  profile:
    | (ProfileData & {
        effectivePartEBaseline?: InheritedBaseline | null;
        partDInputs?: StoredPartDInputs;
        effectivePartDInputs?: EffectivePartDInputs | null;
      })
    | null;
  saving: boolean;
  /** Saves the blocks, resolving to whether it saved (the dialog closes then) */
  onSave: (input: Report973ProfileInput) => Promise<boolean>;
  staleOverrides?: readonly CellOverrideValue[];
  onRemoveOverride?: (cellId: string) => Promise<boolean>;
};

/** The button on the page that opens the profile editor. On screen only */
export function ProfileEditorDialog({
  year,
  profile,
  saving,
  onSave,
  staleOverrides,
  onRemoveOverride,
}: DialogProps): ReactElement {
  const [open, setOpen] = useState(false);
  const effective = profile?.effectivePartEBaseline;
  // only worth a note when this year inherits the baseline of an earlier one
  const inherited =
    effective && !profile?.partEBaseline && effective.sourceYear !== year ? effective : null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" disabled={!profile}>
          <SlidersHorizontal className="size-4" />
          Form 973 profile
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Form 973 profile, {year}</DialogTitle>
          <DialogDescription>
            What the books cannot supply. Each block you change is saved whole; blocks you leave
            alone are kept.
          </DialogDescription>
        </DialogHeader>
        {profile && (
          <ProfileEditorForm
            profile={profile}
            effectivePartDInputs={profile.effectivePartDInputs}
            effectiveBaseline={inherited}
            year={year}
            saving={saving}
            staleOverrides={staleOverrides}
            onRemoveOverride={onRemoveOverride}
            onCancel={() => setOpen(false)}
            onSave={async input => {
              if (await onSave(input)) {
                setOpen(false);
              }
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
