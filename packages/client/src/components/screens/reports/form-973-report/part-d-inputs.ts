import type { Report973PartDInputsInput } from '../../../../gql/schema-types.js';
import { parseOptionalNumber } from '../form-1214-report/editors/form-values.js';
import type { Message } from './i18n.js';
import type { Tri } from './profile-forms.js';

/**
 * The Part D inputs of a profile as the editor holds them while a person types, and the way back to
 * the mutation's input. Each member is inherited on its own: `unrelatedAbroadQualifying` left out
 * takes the latest earlier year's answer, and `knowledgeAcquisitions` left out takes the latest
 * earlier year's whole list. An empty list is a statement ("no acquisitions from this year on"),
 * not a missing one, so the editor has three modes for the list: inherit, none, or a list. The tax
 * categories of R&D tools used in Israel (`toolsInIsraelTaxCategoryIds`) are a list of the same
 * kind, with the same three modes.
 */

export const MIN_ACQUISITION_YEAR = 1959;
export const MAX_ACQUISITION_YEAR = 2100;
export const MAX_ACQUISITIONS = 50;
export const MAX_TOOLS_TAX_CATEGORIES = 50;

export type AcquisitionDraft = {
  description: string;
  year: string;
  amount: string;
  location: 'ISRAEL' | 'ABROAD';
  qualifying: boolean;
};

export type AcquisitionsMode = 'inherit' | 'none' | 'list';

export type PartDInputsDraft = {
  /** `''` inherits the earlier year's answer (or the default, yes) */
  unrelatedAbroad: Tri;
  acquisitionsMode: AcquisitionsMode;
  /** The rows of the list; only read in `list` mode, kept while the mode is switched */
  acquisitions: AcquisitionDraft[];
  toolsMode: AcquisitionsMode;
  /** The ids of the tax categories ticked; only read in `list` mode, kept while the mode is switched */
  tools: string[];
};

/** An R&D tax category the tools list can name */
export type RndTaxCategoryOption = { id: string; name: string | null };

/** A stored acquisition, as the profile query returns it */
export type StoredAcquisition = {
  description?: string | null;
  year: number;
  amount: number;
  location: string;
  qualifying: boolean;
};

/** This year's own Part D inputs, as the profile query returns them: null members are inherited */
export type StoredPartDInputs = {
  unrelatedAbroadQualifying?: boolean | null;
  knowledgeAcquisitions?: readonly StoredAcquisition[] | null;
  toolsInIsraelTaxCategoryIds?: readonly string[] | null;
} | null;

/** The inputs in force for the year, with the year each member comes from */
export type EffectivePartDInputs = {
  unrelatedAbroadQualifying?: boolean | null;
  unrelatedAbroadQualifyingYear?: number | null;
  knowledgeAcquisitions: readonly StoredAcquisition[];
  knowledgeAcquisitionsYear?: number | null;
  toolsInIsraelTaxCategoryIds?: readonly string[] | null;
  toolsInIsraelTaxCategoryIdsYear?: number | null;
};

export const emptyAcquisition = (): AcquisitionDraft => ({
  description: '',
  year: '',
  amount: '',
  location: 'ISRAEL',
  qualifying: true,
});

export function acquisitionToDraft(stored: StoredAcquisition): AcquisitionDraft {
  return {
    description: stored.description ?? '',
    year: String(stored.year),
    amount: String(stored.amount),
    location: stored.location === 'ABROAD' ? 'ABROAD' : 'ISRAEL',
    qualifying: stored.qualifying,
  };
}

/**
 * The rows the list starts with when the mode is switched to "list" while the draft has none of its
 * own: the list in force (`effectivePartDInputs`, the one the year inherits), so that a person
 * edits the inherited list rather than retyping it, or a blank row when nothing is in force. A
 * draft that already has rows keeps them.
 */
export function rowsOnSwitchToList(
  draft: PartDInputsDraft,
  effective: EffectivePartDInputs | null | undefined,
): AcquisitionDraft[] {
  if (draft.acquisitions.length > 0) {
    return draft.acquisitions;
  }
  const inherited = effective?.knowledgeAcquisitions ?? [];
  return inherited.length > 0 ? inherited.map(acquisitionToDraft) : [emptyAcquisition()];
}

/**
 * The editor's starting state from this year's own inputs: an unstored member starts as
 * "inherit", a stored empty list as "none", a stored list as its rows.
 */
export function partDInputsToDraft(stored: StoredPartDInputs | undefined): PartDInputsDraft {
  const list = stored?.knowledgeAcquisitions;
  const unrelated = stored?.unrelatedAbroadQualifying;
  const tools = stored?.toolsInIsraelTaxCategoryIds;
  return {
    toolsMode: tools == null ? 'inherit' : tools.length === 0 ? 'none' : 'list',
    tools: [...(tools ?? [])],
    unrelatedAbroad: unrelated == null ? '' : unrelated ? 'yes' : 'no',
    acquisitionsMode: list == null ? 'inherit' : list.length === 0 ? 'none' : 'list',
    acquisitions: (list ?? []).map(acquisitionToDraft),
  };
}

const sameAcquisition = (a: AcquisitionDraft, b: AcquisitionDraft): boolean =>
  a.description === b.description &&
  a.year === b.year &&
  a.amount === b.amount &&
  a.location === b.location &&
  a.qualifying === b.qualifying;

/** Whether the draft differs from where the editor started (an unused list does not count) */
export function partDInputsChanged(draft: PartDInputsDraft, initial: PartDInputsDraft): boolean {
  if (draft.unrelatedAbroad !== initial.unrelatedAbroad) {
    return true;
  }
  if (
    draft.acquisitionsMode !== initial.acquisitionsMode ||
    draft.toolsMode !== initial.toolsMode
  ) {
    return true;
  }
  if (
    draft.toolsMode === 'list' &&
    (draft.tools.length !== initial.tools.length ||
      draft.tools.some(id => !initial.tools.includes(id)))
  ) {
    return true;
  }
  if (draft.acquisitionsMode !== 'list') {
    return false;
  }
  return (
    draft.acquisitions.length !== initial.acquisitions.length ||
    draft.acquisitions.some((row, index) => !sameAcquisition(row, initial.acquisitions[index]))
  );
}

/**
 * The ids the tools list starts with when the mode is switched to "list" while the draft has none
 * ticked: the list in force, so that a person adds to the inherited list rather than replacing it.
 */
export function toolsOnSwitchToList(
  draft: PartDInputsDraft,
  effective: EffectivePartDInputs | null | undefined,
): string[] {
  return draft.tools.length > 0 ? draft.tools : [...(effective?.toolsInIsraelTaxCategoryIds ?? [])];
}

/**
 * The tax categories the tools list offers: the R&D tax categories of the books (those of the
 * classification table), then any id that is ticked or in force and is not among them (a category
 * with no R&D line in the period), which has no name to show.
 */
export function toolsOptions(
  categories: readonly RndTaxCategoryOption[],
  draft: PartDInputsDraft,
  effective: EffectivePartDInputs | null | undefined,
): RndTaxCategoryOption[] {
  const options = new Map<string, RndTaxCategoryOption>();
  for (const category of categories) {
    if (!options.has(category.id)) {
      options.set(category.id, category);
    }
  }
  for (const id of [...draft.tools, ...(effective?.toolsInIsraelTaxCategoryIds ?? [])]) {
    if (!options.has(id)) {
      options.set(id, { id, name: null });
    }
  }
  return [...options.values()];
}

export type PartDInputsResult =
  | { ok: true; input: Report973PartDInputsInput | null }
  | { ok: false; errors: Record<string, Message> };

/** The key of an error of row `index`: `acquisitions.2.year` */
export const acquisitionErrorKey = (index: number, field: string): string =>
  `acquisitions.${index}.${field}`;

/**
 * The block to save. A member left to inherit is left out; the block is `null` (cleared) when all
 * inherit. `list` mode needs at least one acquisition, each with a year from 1959 to 2100 and an
 * amount that is not negative, and at least one tax category for the tools.
 */
export function partDInputsToInput(draft: PartDInputsDraft): PartDInputsResult {
  const errors: Record<string, Message> = {};
  const input: Report973PartDInputsInput = {};

  if (draft.unrelatedAbroad !== '') {
    input.unrelatedAbroadQualifying = draft.unrelatedAbroad === 'yes';
  }

  if (draft.toolsMode === 'none') {
    input.toolsInIsraelTaxCategoryIds = [];
  } else if (draft.toolsMode === 'list') {
    if (draft.tools.length === 0) {
      errors.tools = { key: 'errorPickToolsCategory' };
    } else if (draft.tools.length > MAX_TOOLS_TAX_CATEGORIES) {
      errors.tools = {
        key: 'errorTooManyToolsCategories',
        params: { max: MAX_TOOLS_TAX_CATEGORIES },
      };
    }
    input.toolsInIsraelTaxCategoryIds = [...draft.tools];
  }

  if (draft.acquisitionsMode === 'none') {
    input.knowledgeAcquisitions = [];
  } else if (draft.acquisitionsMode === 'list') {
    if (draft.acquisitions.length === 0) {
      errors.acquisitions = { key: 'errorAddAcquisition' };
    } else if (draft.acquisitions.length > MAX_ACQUISITIONS) {
      errors.acquisitions = {
        key: 'errorTooManyAcquisitions',
        params: { max: MAX_ACQUISITIONS },
      };
    }
    input.knowledgeAcquisitions = draft.acquisitions.map((row, index) => {
      const year = Number(row.year.trim());
      if (
        row.year.trim() === '' ||
        !Number.isInteger(year) ||
        year < MIN_ACQUISITION_YEAR ||
        year > MAX_ACQUISITION_YEAR
      ) {
        errors[acquisitionErrorKey(index, 'year')] = {
          key: 'errorAcquisitionYear',
          params: { min: MIN_ACQUISITION_YEAR, max: MAX_ACQUISITION_YEAR },
        };
      }
      const amount = parseOptionalNumber(row.amount.trim());
      if (amount === undefined || amount === null) {
        errors[acquisitionErrorKey(index, 'amount')] = { key: 'errorPlainNumber' };
      } else if (amount < 0) {
        errors[acquisitionErrorKey(index, 'amount')] = { key: 'errorNegative' };
      }
      const description = row.description.trim();
      return {
        ...(description === '' ? {} : { description }),
        year,
        amount: amount ?? 0,
        location: row.location,
        qualifying: row.qualifying,
      };
    });
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, input: Object.keys(input).length === 0 ? null : input };
}

/** What the unrelated-abroad answer in force says, for the editor's note */
export function unrelatedAbroadNote(effective: EffectivePartDInputs | null | undefined): Message {
  const value = effective?.unrelatedAbroadQualifying;
  if (value == null) {
    return { key: 'unrelatedAbroadDefault' };
  }
  const year = effective?.unrelatedAbroadQualifyingYear;
  if (year == null) {
    return { key: value ? 'unrelatedAbroadInForceYesNoYear' : 'unrelatedAbroadInForceNoNoYear' };
  }
  return {
    key: value ? 'unrelatedAbroadInForceYes' : 'unrelatedAbroadInForceNo',
    params: { year },
  };
}

/** What the list in force says, for the editor's note */
export function acquisitionsNote(effective: EffectivePartDInputs | null | undefined): Message {
  const list = effective?.knowledgeAcquisitions ?? [];
  const year = effective?.knowledgeAcquisitionsYear;
  if (year == null) {
    return { key: 'acquisitionsNoYear' };
  }
  if (list.length === 0) {
    return { key: 'acquisitionsInForceNone', params: { year } };
  }
  return list.length === 1
    ? { key: 'acquisitionsInForceOne', params: { year } }
    : { key: 'acquisitionsInForceMany', params: { count: list.length, year } };
}

/** What the tools list in force says, for the editor's note */
export function toolsNote(effective: EffectivePartDInputs | null | undefined): Message {
  const count = effective?.toolsInIsraelTaxCategoryIds?.length ?? 0;
  const year = effective?.toolsInIsraelTaxCategoryIdsYear;
  if (year == null) {
    return { key: 'toolsNoYear' };
  }
  if (count === 0) {
    return { key: 'toolsInForceNone', params: { year } };
  }
  return count === 1
    ? { key: 'toolsInForceOne', params: { year } }
    : { key: 'toolsInForceMany', params: { count, year } };
}
