import { useMemo, useState, type ReactElement } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { Report973ProfileInput } from '../../../../gql/schema-types.js';
import { language } from '../../../../i18n/index.js';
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
import { ReportLangToggle } from '../depreciation-report/report-lang-toggle.js';
import type { CellOverrideValue } from './helpers.js';
import {
  translateMessage,
  useProfileLabels,
  type Message,
  type ReportLang,
  type TranslateFn,
} from './i18n.js';
import { PartDInputsEditor } from './part-d-inputs-editor.js';
import {
  partDInputsChanged,
  partDInputsToDraft,
  partDInputsToInput,
  type EffectivePartDInputs,
  type RndTaxCategoryOption,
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
  lang,
}: {
  id: string;
  field: ProfileField;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  lang: ReportLang;
}): ReactElement {
  const t = useProfileLabels(lang);
  return (
    <div className="space-y-1.5" data-testid={`field-${id}`}>
      <Label htmlFor={id}>{t(field.label)}</Label>
      {field.kind === 'tri' ? (
        <div>
          <TriControl label={t(field.label)} value={value} onChange={onChange} lang={lang} />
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
      {field.hint && !error && <p className="text-xs text-muted-foreground">{t(field.hint)}</p>}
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
  /** The R&D tax categories of the books, for the list of R&D tools used in Israel */
  rndTaxCategories?: readonly RndTaxCategoryOption[];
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
  /** The language of the labels (English when absent) */
  lang?: ReportLang;
};

/** The overrides that match no cell of the form: nothing on the sheet shows or clears them */
function StaleOverrides({
  overrides,
  saving,
  onRemove,
  t,
}: {
  overrides: readonly CellOverrideValue[];
  saving: boolean;
  onRemove: (cellId: string) => void;
  t: TranslateFn;
}): ReactElement {
  return (
    <fieldset
      className="space-y-2 border-t pt-4"
      data-testid="stale-overrides"
      aria-label={t('staleOverridesTitle')}
    >
      <legend className="font-semibold">{t('staleOverridesTitle')}</legend>
      <p className="text-sm text-muted-foreground">{t('staleOverridesDescription')}</p>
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
              aria-label={t('removeOverride', { cellId: override.cellId })}
              onClick={() => onRemove(override.cellId)}
            >
              {t('remove')}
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
 * The Part D inputs (whether R&D by an unrelated party abroad is qualifying, the tax categories of
 * R&D tools used in Israel, and the knowledge acquisitions of row 21) are one block too, but each
 * member inherits on its own: "Inherit" leaves the member out, an empty list means none from this
 * year on, and a block with every member inheriting is sent as `null` (the year stores nothing). The classification overrides are
 * edited in the table under the sheet, not here.
 * The per-cell overrides are edited on the sheet itself and are not touched here.
 */
export function ProfileEditorForm({
  profile,
  effectivePartDInputs,
  rndTaxCategories,
  effectiveBaseline,
  year,
  saving,
  onSave,
  onCancel,
  staleOverrides = [],
  onRemoveOverride,
  lang = 'en',
}: FormProps): ReactElement {
  const t = useProfileLabels(lang);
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
  // errors are kept as labels, so that switching the language translates the ones on screen
  const [errors, setErrors] = useState<Record<string, Message>>({});
  // Part D's inputs are inherited member by member, so they have an editor of their own
  const initialPartD = useMemo(() => partDInputsToDraft(profile.partDInputs), [profile]);
  const [partD, setPartD] = useState(initialPartD);
  const [partDErrors, setPartDErrors] = useState<Record<string, Message>>({});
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
      aria-label={t('formLabel', { year })}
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
          <legend className="font-semibold">{t(block.title)}</legend>
          <p className="text-sm text-muted-foreground">{t(block.description)}</p>
          {block.key === 'partEBaseline' && effectiveBaseline && (
            <p className="text-sm text-amber-700" data-testid="effective-baseline">
              {t('inheritedBaseline', { sourceYear: effectiveBaseline.sourceYear, year })}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {block.fields.map(field => {
              const error = errors[`${block.key}.${field.name}`];
              return (
                <FieldControl
                  key={field.name}
                  id={`${block.key}.${field.name}`}
                  field={field}
                  value={draft[block.key][field.name] ?? ''}
                  error={error ? translateMessage(lang, error) : undefined}
                  onChange={value => setField(block.key, field.name, value)}
                  lang={lang}
                />
              );
            })}
          </div>
        </fieldset>
      ))}
      <fieldset
        disabled={saving}
        className="space-y-3 border-t pt-4"
        data-testid="block-partDInputs"
      >
        <legend className="font-semibold">{t('partDInputsTitle')}</legend>
        <p className="text-sm text-muted-foreground">{t('partDInputsDescription')}</p>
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
          storesOwnTools={profile.partDInputs?.toolsInIsraelTaxCategoryIds != null}
          rndTaxCategories={rndTaxCategories}
          lang={lang}
        />
      </fieldset>
      {staleOverrides.length > 0 && onRemoveOverride && (
        <StaleOverrides
          overrides={staleOverrides}
          saving={saving}
          onRemove={onRemoveOverride}
          t={t}
        />
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={saving || !dirty}>
          {t('saveProfile')}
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
  /** The R&D tax categories of the books, for the list of R&D tools used in Israel */
  rndTaxCategories?: readonly RndTaxCategoryOption[];
  saving: boolean;
  /** Saves the blocks, resolving to whether it saved (the dialog closes then) */
  onSave: (input: Report973ProfileInput) => Promise<boolean>;
  staleOverrides?: readonly CellOverrideValue[];
  onRemoveOverride?: (cellId: string) => Promise<boolean>;
};

/**
 * The button on the page that opens the profile editor. On screen only. The editor has an EN | עב
 * switch of its own: the report page is in English, and the language picked here is kept while
 * the page is open, the next time the editor opens too.
 */
export function ProfileEditorDialog({
  year,
  profile,
  rndTaxCategories,
  saving,
  onSave,
  staleOverrides,
  onRemoveOverride,
}: DialogProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<ReportLang>(language);
  const t = useProfileLabels(lang);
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
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-3xl"
        dir={lang === 'he' ? 'rtl' : undefined}
        lang={lang === 'he' ? 'he' : undefined}
      >
        <DialogHeader className="sm:text-start">
          {/* clear of the close button, at the top end corner */}
          <div className="flex flex-wrap items-center justify-between gap-2 pe-6">
            <DialogTitle>{t('dialogTitle', { year })}</DialogTitle>
            <ReportLangToggle lang={lang} setLang={setLang} label={t('languageToggle')} />
          </div>
          <DialogDescription>{t('dialogDescription')}</DialogDescription>
        </DialogHeader>
        {profile && (
          <ProfileEditorForm
            profile={profile}
            effectivePartDInputs={profile.effectivePartDInputs}
            rndTaxCategories={rndTaxCategories}
            effectiveBaseline={inherited}
            year={year}
            saving={saving}
            staleOverrides={staleOverrides}
            onRemoveOverride={onRemoveOverride}
            lang={lang}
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
