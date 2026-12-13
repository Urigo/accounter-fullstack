import type { Report973RndClassificationOverrideInput } from '../../../../gql/graphql.js';
import type { ClassificationRowView } from './parts-bcd.js';

/**
 * The R&D classification overrides of Part D as the profile stores them. The server keeps them per
 * profile year and reads every year up to the report year: for a charge and a tax category the
 * latest year's entry replaces an earlier one as a whole, and an entry with no member set resets
 * the key to what the rules compute. `updateReport973Profile` replaces the list of the year it
 * saves, so every save sends the whole list: the helpers here change one group of lines and leave
 * the rest of the list as it was.
 *
 * A row of the classification table is a group of lines (one counterparty and tax category,
 * classified alike), keyed by a list of charges; an override is saved as one entry per charge.
 */

/** The most entries a year's profile holds (the server's limit) */
export const MAX_RND_OVERRIDES = 500;

export type RndLocation = 'ISRAEL' | 'ABROAD';

/** An override as the profile query returns it: a member that is null keeps the computed value */
export type RndOverrideValue = {
  chargeId: string;
  taxCategoryId: string;
  row?: number | null;
  location?: RndLocation | string | null;
  qualifying?: boolean | null;
};

/** What a person picks for a group: a member left null keeps what the rules computed */
export type RndOverrideMembers = {
  row: number | null;
  location: RndLocation | null;
  qualifying: boolean | null;
};

/** The same, as the editor holds it: the selects' values, `''` for "as computed" */
export type RndOverrideDraft = { row: string; location: string; qualifying: string };

export const RND_ROWS: readonly { row: number; label: string }[] = [
  { row: 20, label: '20 · Direct' },
  { row: 21, label: '21 · Knowledge acquisition' },
  { row: 22, label: '22 · Related subcontractor' },
  { row: 23, label: '23 · Unrelated subcontractor' },
  { row: 24, label: '24 · Loaned employer' },
];

const keyOf = (override: Pick<RndOverrideValue, 'chargeId' | 'taxCategoryId'>): string =>
  `${override.chargeId}:${override.taxCategoryId}`;

const keysOfRow = (group: Pick<ClassificationRowView, 'chargeIds' | 'taxCategoryId'>): string[] =>
  group.chargeIds.map(chargeId => keyOf({ chargeId, taxCategoryId: group.taxCategoryId }));

/** The entries of this year's list that belong to the group's lines */
export function entriesOfGroup(
  overrides: readonly RndOverrideValue[],
  group: Pick<ClassificationRowView, 'chargeIds' | 'taxCategoryId'>,
): RndOverrideValue[] {
  const keys = new Set(keysOfRow(group));
  return overrides.filter(override => keys.has(keyOf(override)));
}

const isReset = (override: RndOverrideValue): boolean =>
  override.row == null && override.location == null && override.qualifying == null;

/** What this year's list says about a group */
export type GroupOverrideState =
  | { kind: 'NONE' }
  /** Every line has an entry that resets it to the computed values */
  | { kind: 'RESET'; entries: RndOverrideValue[] }
  /** Some of the lines have entries, or entries that differ; `members` are the first entry's */
  | { kind: 'SET'; entries: RndOverrideValue[]; members: RndOverrideMembers; uniform: boolean };

const membersOf = (override: RndOverrideValue): RndOverrideMembers => ({
  row: override.row ?? null,
  location: (override.location as RndLocation | null | undefined) ?? null,
  qualifying: override.qualifying ?? null,
});

const sameMembers = (a: RndOverrideValue, b: RndOverrideValue): boolean =>
  (a.row ?? null) === (b.row ?? null) &&
  (a.location ?? null) === (b.location ?? null) &&
  (a.qualifying ?? null) === (b.qualifying ?? null);

export function groupOverrideState(
  overrides: readonly RndOverrideValue[],
  group: Pick<ClassificationRowView, 'chargeIds' | 'taxCategoryId'>,
): GroupOverrideState {
  const entries = entriesOfGroup(overrides, group);
  if (entries.length === 0) {
    return { kind: 'NONE' };
  }
  if (entries.every(isReset)) {
    return { kind: 'RESET', entries };
  }
  const first = entries.find(entry => !isReset(entry)) ?? entries[0];
  return {
    kind: 'SET',
    entries,
    members: membersOf(first),
    uniform: entries.length === group.chargeIds.length && entries.every(e => sameMembers(e, first)),
  };
}

const draftOf = (members: RndOverrideMembers): RndOverrideDraft => ({
  row: members.row === null ? '' : String(members.row),
  location: members.location ?? '',
  qualifying: members.qualifying === null ? '' : members.qualifying ? 'yes' : 'no',
});

/**
 * What the editor starts with. This year's entries come first. A group whose override is inherited
 * from an earlier year starts from the classification it shows now, since an entry saved this year
 * replaces the earlier one as a whole; every other group starts as computed.
 */
export function draftForGroup(
  group: ClassificationRowView,
  overrides: readonly RndOverrideValue[],
): RndOverrideDraft {
  const state = groupOverrideState(overrides, group);
  if (state.kind === 'SET') {
    return draftOf(state.members);
  }
  if (state.kind === 'NONE' && group.source === 'OVERRIDE') {
    return draftOf({ row: group.row, location: group.location, qualifying: group.qualifying });
  }
  return { row: '', location: '', qualifying: '' };
}

/** The draft's members; `''` is null */
export function membersOfDraft(draft: RndOverrideDraft): RndOverrideMembers {
  return {
    row: draft.row === '' ? null : Number(draft.row),
    location: draft.location === '' ? null : (draft.location as RndLocation),
    qualifying: draft.qualifying === '' ? null : draft.qualifying === 'yes',
  };
}

export const hasMembers = (members: RndOverrideMembers): boolean =>
  members.row !== null || members.location !== null || members.qualifying !== null;

/**
 * The list with an entry for each of the group's lines set to these members (replacing the group's
 * earlier entries, the rest of the list untouched). With no member set the entries reset the lines
 * to the computed values.
 */
export function withGroupOverride(
  overrides: readonly RndOverrideValue[],
  group: Pick<ClassificationRowView, 'chargeIds' | 'taxCategoryId'>,
  members: RndOverrideMembers,
): RndOverrideValue[] {
  const keys = new Set(keysOfRow(group));
  const rest = overrides.filter(override => !keys.has(keyOf(override)));
  const entries = group.chargeIds.map((chargeId): RndOverrideValue => ({
    chargeId,
    taxCategoryId: group.taxCategoryId,
    ...members,
  }));
  return [...rest, ...entries];
}

/** The list without the group's entries: an earlier year's override, if any, applies again */
export function withoutGroupOverride(
  overrides: readonly RndOverrideValue[],
  group: Pick<ClassificationRowView, 'chargeIds' | 'taxCategoryId'>,
): RndOverrideValue[] {
  const keys = new Set(keysOfRow(group));
  return overrides.filter(override => !keys.has(keyOf(override)));
}

/** Why a list cannot be saved, or null */
export function overrideListProblem(overrides: readonly RndOverrideValue[]): string | null {
  return overrides.length > MAX_RND_OVERRIDES
    ? `A year holds at most ${MAX_RND_OVERRIDES} classification overrides (this would make ${overrides.length}). Change the vendor's R&D role or relation instead.`
    : null;
}

/** The overrides as the mutation takes them: a member that is null is left out */
export function toRndOverrideInput(
  overrides: readonly RndOverrideValue[],
): Report973RndClassificationOverrideInput[] {
  return overrides.map(override => ({
    chargeId: override.chargeId,
    taxCategoryId: override.taxCategoryId,
    ...(override.row == null ? {} : { row: override.row }),
    ...(override.location == null ? {} : { location: override.location as RndLocation }),
    ...(override.qualifying == null ? {} : { qualifying: override.qualifying }),
  }));
}
