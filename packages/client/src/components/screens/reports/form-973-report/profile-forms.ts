import type { Report973ProfileInput } from '../../../../gql/graphql.js';
import { parseOptionalNumber } from '../form-1214-report/editors/form-values.js';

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

export type ProfileField = { name: string; label: string; kind: FieldKind; hint?: string };

export type ProfileBlock = {
  key: ProfileBlockKey;
  title: string;
  description: string;
  fields: readonly ProfileField[];
};

export const PROFILE_BLOCKS: readonly ProfileBlock[] = [
  {
    key: 'groupFigures',
    title: 'Group figures',
    description:
      'Group revenue (field 6) and the whole group’s employees and salaries (Part E rows 32 and 34).',
    fields: [
      {
        name: 'groupRevenueBillions',
        label: 'Group revenue (NIS billions)',
        kind: 'number',
        hint: '10 or more makes a special preferred technological enterprise',
      },
      { name: 'groupEmployees', label: 'Group employees', kind: 'number' },
      { name: 'groupSalaries', label: 'Group salaries (NIS)', kind: 'number' },
    ],
  },
  {
    key: 'partEBaseline',
    title: 'Part E baseline',
    description:
      'The two-year average before the first benefit year, a fixed fact. A year without its own baseline uses the latest earlier one.',
    fields: [
      { name: 'israelEmployees', label: 'Employees in Israel', kind: 'number' },
      { name: 'groupEmployees', label: 'Employees in the group', kind: 'number' },
      { name: 'israelSalaries', label: 'Salaries in Israel (NIS)', kind: 'number' },
      { name: 'groupSalaries', label: 'Salaries in the group (NIS)', kind: 'number' },
    ],
  },
  {
    key: 'competitiveEnterprise',
    title: 'Competitive enterprise (field 5)',
    description:
      'Tick one at most: the report raises an issue when both are yes. The direct answer replaces the one derived from the 901א tests.',
    fields: [
      { name: 'indirect', label: 'Indirect competitive enterprise', kind: 'tri' },
      {
        name: 'directOverride',
        label: 'Direct competitive enterprise (replaces the derived one)',
        kind: 'tri',
      },
    ],
  },
  {
    key: 'regulation10',
    title: 'Regulation 10 (field 7)',
    description: 'The transitional provision, which applied only to tax years up to 2021.',
    fields: [{ name: 'applied', label: 'Regulation 10 applied', kind: 'tri' }],
  },
  {
    key: 'declaration',
    title: 'Declaration',
    description:
      'Who signs the declaration, and the date. The signature and the stamp are by hand.',
    fields: [
      { name: 'signerName', label: 'Name', kind: 'text' },
      { name: 'signerRole', label: 'Role', kind: 'text' },
      { name: 'signedOn', label: 'Date', kind: 'date' },
    ],
  },
  {
    key: 'partFInputs',
    title: 'Part F attribution (technological enterprise)',
    description:
      'Income attributed to production (row 36) and to marketing (row 37), in NIS. Each reduces the income that row 35 takes the nexus ratio of. This year only: nothing is inherited from earlier years. Leave empty for none.',
    fields: [
      {
        name: 'productionAttribution',
        label: 'Attributed to production (row 36)',
        kind: 'number',
        hint: 'Direct production costs plus 10%, or a transfer-pricing figure. Not the cost of sales',
      },
      {
        name: 'marketingAttribution',
        label: 'Attributed to marketing (row 37)',
        kind: 'number',
        hint: 'A transfer-pricing figure; empty when none',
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
  { ok: true; input: Report973ProfileInput } | { ok: false; errors: Record<string, string> };

type FieldValue = number | boolean | string | null;

function parseField(field: ProfileField, text: string): { value: FieldValue } | { error: string } {
  const trimmed = text.trim();
  switch (field.kind) {
    case 'number': {
      const parsedNumber = parseOptionalNumber(trimmed);
      if (parsedNumber === undefined) {
        return { error: 'Enter a plain number, like 1234.5' };
      }
      if (parsedNumber !== null && parsedNumber < 0) {
        return { error: 'Must not be negative' };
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
      return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? { value: trimmed } : { error: 'Pick a date' };
    }
    default: {
      return { value: trimmed === '' ? null : trimmed };
    }
  }
}

/**
 * The mutation input for the edits: only the blocks that differ from `initial`. Returns the
 * errors by `block.field` when a field cannot be saved, and an empty input when nothing changed.
 */
export function draftToInput(draft: ProfileDraft, initial: ProfileDraft): DraftResult {
  const input: Record<string, Record<string, FieldValue> | null> = {};
  const errors: Record<string, string> = {};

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
