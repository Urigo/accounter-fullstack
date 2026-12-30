import type { Report973ProfileInput } from '../../../../gql/schema-types.js';
import { parseOptionalNumber } from '../form-1214-report/editors/form-values.js';
import type { LabelKey, Message } from './i18n.js';

/**
 * The form 973 profile as the editor holds it while a person types (every field a string) and the
 * way back to the mutation's input. A block of the profile is replaced as a whole: an unchanged
 * block is left out of the input (the server keeps it), a changed one is sent in full, and a
 * changed block with every field emptied is sent as `null` (the server clears it).
 */

/** A yes / no / not-set answer */
export type Tri = '' | 'yes' | 'no';

export type FieldKind = 'number' | 'tri' | 'text' | 'date';

export type ProfileBlockKey =
  | 'groupFigures'
  | 'partEBaseline'
  | 'competitiveEnterprise'
  | 'regulation10'
  | 'declaration'
  | 'partFInputs';

/** A field of a block; its label and hint are keys of the editor's labels (`i18n.ts`) */
export type ProfileField = { name: string; label: LabelKey; kind: FieldKind; hint?: LabelKey };

export type ProfileBlock = {
  key: ProfileBlockKey;
  title: LabelKey;
  description: LabelKey;
  fields: readonly ProfileField[];
};

export const PROFILE_BLOCKS: readonly ProfileBlock[] = [
  {
    key: 'groupFigures',
    title: 'groupFiguresTitle',
    description: 'groupFiguresDescription',
    fields: [
      {
        name: 'groupRevenueBillions',
        label: 'groupRevenueBillions',
        kind: 'number',
        hint: 'groupRevenueBillionsHint',
      },
      { name: 'groupEmployees', label: 'groupEmployees', kind: 'number' },
      { name: 'groupSalaries', label: 'groupSalaries', kind: 'number' },
    ],
  },
  {
    key: 'partEBaseline',
    title: 'partEBaselineTitle',
    description: 'partEBaselineDescription',
    fields: [
      { name: 'israelEmployees', label: 'baselineIsraelEmployees', kind: 'number' },
      { name: 'groupEmployees', label: 'baselineGroupEmployees', kind: 'number' },
      { name: 'israelSalaries', label: 'baselineIsraelSalaries', kind: 'number' },
      { name: 'groupSalaries', label: 'baselineGroupSalaries', kind: 'number' },
    ],
  },
  {
    key: 'competitiveEnterprise',
    title: 'competitiveEnterpriseTitle',
    description: 'competitiveEnterpriseDescription',
    fields: [
      { name: 'indirect', label: 'indirectCompetitive', kind: 'tri' },
      { name: 'directOverride', label: 'directCompetitiveOverride', kind: 'tri' },
    ],
  },
  {
    key: 'regulation10',
    title: 'regulation10Title',
    description: 'regulation10Description',
    fields: [{ name: 'applied', label: 'regulation10Applied', kind: 'tri' }],
  },
  {
    key: 'declaration',
    title: 'declarationTitle',
    description: 'declarationDescription',
    fields: [
      { name: 'signerName', label: 'signerName', kind: 'text' },
      { name: 'signerRole', label: 'signerRole', kind: 'text' },
      { name: 'signedOn', label: 'signedOn', kind: 'date' },
    ],
  },
  {
    key: 'partFInputs',
    title: 'partFInputsTitle',
    description: 'partFInputsDescription',
    fields: [
      {
        name: 'productionAttribution',
        label: 'productionAttribution',
        kind: 'number',
        hint: 'productionAttributionHint',
      },
      {
        name: 'marketingAttribution',
        label: 'marketingAttribution',
        kind: 'number',
        hint: 'marketingAttributionHint',
      },
    ],
  },
];

export type ProfileDraft = Record<ProfileBlockKey, Record<string, string>>;

/** The stored profile, as much of it as the editor reads (the query returns more) */
export type ProfileData = Partial<
  Record<
    ProfileBlockKey,
    {
      [field: string]: number | boolean | string | null | undefined;
    } | null
  >
>;

function fieldText(kind: FieldKind, value: number | boolean | string | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (kind === 'tri') {
    return value ? 'yes' : 'no';
  }
  return String(value);
}

/** The editor's starting state: the stored blocks as strings, an empty block for a missing one */
export function profileToDraft(profile: ProfileData | null | undefined): ProfileDraft {
  const draft = {} as ProfileDraft;
  for (const block of PROFILE_BLOCKS) {
    const stored = profile?.[block.key];
    draft[block.key] = Object.fromEntries(
      block.fields.map(field => [field.name, fieldText(field.kind, stored?.[field.name])]),
    );
  }
  return draft;
}

export type DraftResult =
  { ok: true; input: Report973ProfileInput } | { ok: false; errors: Record<string, Message> };

type FieldValue = number | boolean | string | null;

function parseField(field: ProfileField, text: string): { value: FieldValue } | { error: Message } {
  const trimmed = text.trim();
  switch (field.kind) {
    case 'number': {
      const parsedNumber = parseOptionalNumber(trimmed);
      if (parsedNumber === undefined) {
        return { error: { key: 'errorPlainNumber' } };
      }
      if (parsedNumber !== null && parsedNumber < 0) {
        return { error: { key: 'errorNegative' } };
      }
      return { value: parsedNumber };
    }
    case 'tri': {
      return { value: trimmed === 'yes' ? true : trimmed === 'no' ? false : null };
    }
    case 'date': {
      if (trimmed === '') {
        return { value: null };
      }
      return /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
        ? { value: trimmed }
        : { error: { key: 'errorPickDate' } };
    }
    default: {
      return { value: trimmed === '' ? null : trimmed };
    }
  }
}

/**
 * The mutation input for the edits: only the blocks that differ from `initial`. Returns the
 * errors by `block.field` (labels, translated when shown) when a field cannot be saved, and an empty input when nothing changed.
 */
export function draftToInput(draft: ProfileDraft, initial: ProfileDraft): DraftResult {
  const input: Record<string, Record<string, FieldValue> | null> = {};
  const errors: Record<string, Message> = {};

  for (const block of PROFILE_BLOCKS) {
    const unchanged = block.fields.every(
      field => draft[block.key][field.name] === initial[block.key][field.name],
    );
    if (unchanged) {
      continue;
    }
    const values: Record<string, FieldValue> = {};
    for (const field of block.fields) {
      const parsedField = parseField(field, draft[block.key][field.name] ?? '');
      if ('error' in parsedField) {
        errors[`${block.key}.${field.name}`] = parsedField.error;
      } else {
        values[field.name] = parsedField.value;
      }
    }
    input[block.key] = Object.values(values).every(value => value === null) ? null : values;
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, input: input as Report973ProfileInput };
}

/** Whether there is anything to save */
export function hasChanges(input: Report973ProfileInput): boolean {
  return Object.keys(input).length > 0;
}
