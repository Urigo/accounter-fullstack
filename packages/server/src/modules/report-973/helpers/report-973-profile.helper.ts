import { GraphQLError } from 'graphql';
import type {
  Report973CellOverride,
  Report973CellOverrideInput,
  Report973CompetitiveEnterpriseInput,
  Report973DeclarationInput,
  Report973EffectivePartDInputs,
  Report973EffectiveRndClassificationOverride as Report973EffectiveRndClassificationOverrideGql,
  Report973GroupFiguresInput,
  Report973KnowledgeAcquisition,
  Report973PartDInputs,
  Report973PartDInputsInput,
  Report973PartEBaselineInput,
  Report973PartFInputsInput,
  Report973ProfileInput,
  Report973Regulation10Input,
  Report973RndClassificationOverride,
  Report973RndClassificationOverrideInput,
} from '../../../__generated__/types.js';
import { currentTenantYear } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type {
  IGetReport973ProfilesByOwnerAndYearsResult,
  Report973CellOverrideData,
  Report973CompetitiveEnterpriseData,
  Report973DeclarationData,
  Report973EffectivePartDProfile,
  Report973EffectiveRndClassificationOverride,
  Report973GroupFiguresData,
  Report973KnowledgeAcquisitionData,
  Report973PartDInputsData,
  Report973PartEBaselineData,
  Report973PartFInputsData,
  Report973ProfileProto,
  Report973Regulation10Data,
  Report973RndClassificationOverrideData,
} from '../types.js';

/** The first tax year of the technological-enterprise regime; the table's CHECK starts here too. */
export const MIN_REPORT_973_YEAR = 2017;
/** Most cell overrides one profile stores (the table's CHECK repeats it). */
export const MAX_CELL_OVERRIDES = 200;
/** Longest free text stored (signer, role, a text override). */
export const MAX_PROFILE_TEXT_LENGTH = 200;
/** Most R&D classification overrides one profile stores (the table's CHECK repeats it). */
export const MAX_RND_CLASSIFICATION_OVERRIDES = 500;
/** The year bounds of a knowledge acquisition: those of the benefited asset columns. */
const MIN_ACQUISITION_YEAR = 1959;
const MAX_ACQUISITION_YEAR = 2100;
/** Most row 21 knowledge acquisitions one profile stores. */
export const MAX_KNOWLEDGE_ACQUISITIONS = 50;
/** Most tax categories of R&D tools used in Israel one profile stores. */
export const MAX_TOOLS_TAX_CATEGORIES = 50;
/** Longest cell id stored. */
export const MAX_CELL_ID_LENGTH = 100;
/** Largest amount stored: a sanity bound that keeps JSON numbers exact enough. */
export const MAX_PROFILE_AMOUNT = 1e15;

type Maybe<T> = T | null | undefined;

function badUserInput(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

/**
 * Throws `BAD_USER_INPUT` unless `year` is a tax year form 973 covers: from the first year of the
 * technological-enterprise regime up to the current tenant year.
 */
export function assertReport973Year(year: number, argName = 'year'): void {
  const max = currentTenantYear();
  if (!Number.isInteger(year) || year < MIN_REPORT_973_YEAR || year > max) {
    throw badUserInput(
      `${argName} must be a year between ${MIN_REPORT_973_YEAR} and ${max} (got ${year})`,
    );
  }
}

/** Drops the `undefined` members, so stored JSON carries only what is set. */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, member]) => member !== undefined),
  ) as T;
}

/** Trimmed text; empty becomes unset. */
function normalizeText(value: Maybe<string>, path: string): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed.length > MAX_PROFILE_TEXT_LENGTH) {
    throw badUserInput(
      `${path} must be at most ${MAX_PROFILE_TEXT_LENGTH} characters (got ${trimmed.length})`,
    );
  }
  return trimmed;
}

/** A finite, non-negative amount or count; null / undefined become unset. */
function normalizeAmount(value: Maybe<number>, path: string): number | undefined {
  if (value == null) {
    return undefined;
  }
  if (!Number.isFinite(value) || value < 0 || value > MAX_PROFILE_AMOUNT) {
    throw badUserInput(
      `${path} must be a number between 0 and ${MAX_PROFILE_AMOUNT} (got ${value})`,
    );
  }
  return value;
}

function normalizeBoolean(value: Maybe<boolean>): boolean | undefined {
  return value ?? undefined;
}

export function normalizeGroupFigures(
  input: Report973GroupFiguresInput,
): Report973GroupFiguresData {
  return compact({
    groupRevenueBillions: normalizeAmount(
      input.groupRevenueBillions,
      'groupFigures.groupRevenueBillions',
    ),
    groupEmployees: normalizeAmount(input.groupEmployees, 'groupFigures.groupEmployees'),
    groupSalaries: normalizeAmount(input.groupSalaries, 'groupFigures.groupSalaries'),
  });
}

export function normalizePartEBaseline(
  input: Report973PartEBaselineInput,
): Report973PartEBaselineData {
  return compact({
    israelEmployees: normalizeAmount(input.israelEmployees, 'partEBaseline.israelEmployees'),
    groupEmployees: normalizeAmount(input.groupEmployees, 'partEBaseline.groupEmployees'),
    israelSalaries: normalizeAmount(input.israelSalaries, 'partEBaseline.israelSalaries'),
    groupSalaries: normalizeAmount(input.groupSalaries, 'partEBaseline.groupSalaries'),
  });
}

export function normalizeCompetitiveEnterprise(
  input: Report973CompetitiveEnterpriseInput,
): Report973CompetitiveEnterpriseData {
  return compact({
    indirect: normalizeBoolean(input.indirect),
    directOverride: normalizeBoolean(input.directOverride),
  });
}

export function normalizeRegulation10(
  input: Report973Regulation10Input,
): Report973Regulation10Data {
  return compact({ applied: normalizeBoolean(input.applied) });
}

/** `YYYY-MM-DD` naming a real calendar day. */
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function normalizeDeclaration(input: Report973DeclarationInput): Report973DeclarationData {
  const signedOn = input.signedOn?.trim();
  if (signedOn && !isCalendarDate(signedOn)) {
    throw badUserInput(`declaration.signedOn must be a date as YYYY-MM-DD (got "${signedOn}")`);
  }
  return compact({
    signerName: normalizeText(input.signerName, 'declaration.signerName'),
    signerRole: normalizeText(input.signerRole, 'declaration.signerRole'),
    signedOn: (signedOn || undefined) as TimelessDateString | undefined,
  });
}

export function normalizePartFInputs(input: Report973PartFInputsInput): Report973PartFInputsData {
  return compact({
    productionAttribution: normalizeAmount(
      input.productionAttribution,
      'partFInputs.productionAttribution',
    ),
    marketingAttribution: normalizeAmount(
      input.marketingAttribution,
      'partFInputs.marketingAttribution',
    ),
  });
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The Part D inputs: the `unrelatedAbroadQualifying` setting, the row 21 acquisitions that were
 * capitalised and so are not in the R&D ledger (at most 50; each with a non-negative amount, a
 * year, a place and the regulation 4 / 7 answer), and the tax categories of R&D tools used in
 * Israel (at most 50 UUIDs; a repeated one is stored once). A member left out is not stored: it
 * inherits the latest earlier year's. An empty list is stored and means none from this year on.
 */
export function normalizePartDInputs(input: Report973PartDInputsInput): Report973PartDInputsData {
  const acquisitions = input.knowledgeAcquisitions ?? undefined;
  if (acquisitions && acquisitions.length > MAX_KNOWLEDGE_ACQUISITIONS) {
    throw badUserInput(
      `partDInputs.knowledgeAcquisitions exceeds the size limit of ${MAX_KNOWLEDGE_ACQUISITIONS} items (got ${acquisitions.length})`,
    );
  }
  const tools = input.toolsInIsraelTaxCategoryIds ?? undefined;
  if (tools && tools.length > MAX_TOOLS_TAX_CATEGORIES) {
    throw badUserInput(
      `partDInputs.toolsInIsraelTaxCategoryIds exceeds the size limit of ${MAX_TOOLS_TAX_CATEGORIES} items (got ${tools.length})`,
    );
  }
  const toolsInIsraelTaxCategoryIds = tools && [
    ...new Set(
      tools.map((id, index) => {
        const trimmed = id.trim().toLowerCase();
        if (!UUID_PATTERN.test(trimmed)) {
          throw badUserInput(
            `R&D tools tax category ${index + 1}: the tax category id must be a UUID (got "${id}")`,
          );
        }
        return trimmed;
      }),
    ),
  ];
  return compact({
    unrelatedAbroadQualifying: normalizeBoolean(input.unrelatedAbroadQualifying),
    toolsInIsraelTaxCategoryIds,
    knowledgeAcquisitions: acquisitions?.map((row, index) => {
      const path = `Knowledge acquisition ${index + 1}`;
      const amount = normalizeAmount(row.amount, `${path}: the amount`);
      if (amount === undefined) {
        throw badUserInput(`${path}: the amount is required`);
      }
      if (
        !Number.isInteger(row.year) ||
        row.year < MIN_ACQUISITION_YEAR ||
        row.year > MAX_ACQUISITION_YEAR
      ) {
        throw badUserInput(
          `${path}: the year must be a whole year from ${MIN_ACQUISITION_YEAR} to ${MAX_ACQUISITION_YEAR} (got ${row.year})`,
        );
      }
      return compact({
        description: normalizeText(row.description, `${path}: the description`),
        amount,
        year: row.year,
        location: row.location,
        qualifying: row.qualifying,
      });
    }),
  });
}

/**
 * R&D classification overrides, keyed by `(chargeId, taxCategoryId)`: each key once, both ids
 * UUIDs, and a row from 20 to 24 when there is one. An entry with no row, location or qualifying is
 * valid: it resets the key to the computed values from this year on (it replaces an earlier year's
 * entry of the key as a whole). At most 500. The order of the list is kept.
 */
export function normalizeRndClassificationOverrides(
  rows: ReadonlyArray<Report973RndClassificationOverrideInput>,
): Report973RndClassificationOverrideData[] {
  if (rows.length > MAX_RND_CLASSIFICATION_OVERRIDES) {
    throw badUserInput(
      `rndClassificationOverrides exceeds the size limit of ${MAX_RND_CLASSIFICATION_OVERRIDES} items (got ${rows.length})`,
    );
  }
  const seen = new Set<string>();
  return rows.map((row, index) => {
    const path = `R&D classification override ${index + 1}`;
    const chargeId = row.chargeId.trim();
    const taxCategoryId = row.taxCategoryId.trim();
    if (!UUID_PATTERN.test(chargeId) || !UUID_PATTERN.test(taxCategoryId)) {
      throw badUserInput(`${path}: the charge id and the tax category id must be UUIDs`);
    }
    const key = `${chargeId}:${taxCategoryId}`;
    if (seen.has(key)) {
      throw badUserInput(
        `${path}: the charge ${chargeId} appears more than once for its tax category`,
      );
    }
    seen.add(key);
    if (row.row != null && (!Number.isInteger(row.row) || row.row < 20 || row.row > 24)) {
      throw badUserInput(`${path}: the row must be a whole number from 20 to 24 (got ${row.row})`);
    }
    return compact({
      chargeId,
      taxCategoryId,
      row: row.row ?? undefined,
      location: row.location ?? undefined,
      qualifying: row.qualifying ?? undefined,
    });
  });
}

/**
 * Cell overrides: trimmed ids, each once, each with exactly one value (a finite number, or a
 * non-empty text). The ids are stored as given: whether a cell exists is for the domain layer to
 * check against the form layout. The order of the list is kept.
 */
export function normalizeCellOverrides(
  rows: ReadonlyArray<Report973CellOverrideInput>,
): Report973CellOverrideData[] {
  if (rows.length > MAX_CELL_OVERRIDES) {
    throw badUserInput(
      `cellOverrides exceeds the size limit of ${MAX_CELL_OVERRIDES} items (got ${rows.length})`,
    );
  }
  const seen = new Set<string>();
  return rows.map((row, index) => {
    // human-readable, 1-based label: the client shows these messages as they are
    const path = `Cell override ${index + 1}`;
    const cellId = row.cellId.trim();
    if (!cellId) {
      throw badUserInput(`${path}: the cell id is required`);
    }
    if (cellId.length > MAX_CELL_ID_LENGTH) {
      throw badUserInput(
        `${path}: the cell id must be at most ${MAX_CELL_ID_LENGTH} characters (got ${cellId.length})`,
      );
    }
    if (seen.has(cellId)) {
      throw badUserInput(`${path}: cell ${cellId} appears more than once`);
    }
    seen.add(cellId);

    const hasNumber = row.numberValue != null;
    const hasText = row.textValue != null;
    if (hasNumber === hasText) {
      throw badUserInput(`${path}: set exactly one of numberValue and textValue for ${cellId}`);
    }
    if (hasNumber) {
      const value = row.numberValue as number;
      // negative values are fine (a change can be a decrease); only the magnitude is bounded
      if (!Number.isFinite(value) || Math.abs(value) > MAX_PROFILE_AMOUNT) {
        throw badUserInput(
          `${path}: the value of ${cellId} must be a number between -${MAX_PROFILE_AMOUNT} and ${MAX_PROFILE_AMOUNT}`,
        );
      }
      return { cellId, value };
    }
    const text = normalizeText(row.textValue, `${path}: the value of ${cellId}`);
    if (text === undefined) {
      throw badUserInput(`${path}: the text value of ${cellId} cannot be empty`);
    }
    return { cellId, value: text };
  });
}

/**
 * The blocks of an `updateReport973Profile` call, ready to store: `undefined` keeps the stored
 * block, any other value replaces it (`{}` / `[]` for a block cleared with an explicit `null`).
 */
export type Report973ProfilePatch = {
  groupFigures?: Report973GroupFiguresData;
  partEBaseline?: Report973PartEBaselineData;
  competitiveEnterprise?: Report973CompetitiveEnterpriseData;
  regulation10?: Report973Regulation10Data;
  declaration?: Report973DeclarationData;
  partFInputs?: Report973PartFInputsData;
  cellOverrides?: Report973CellOverrideData[];
  partDInputs?: Report973PartDInputsData;
  rndClassificationOverrides?: Report973RndClassificationOverrideData[];
};

/** Omitted keeps (`undefined`), `null` becomes `empty`, a value is normalized. */
function block<In, Out>(value: Maybe<In>, empty: Out, normalize: (value: In) => Out) {
  if (value === undefined) {
    return undefined;
  }
  return value === null ? empty : normalize(value);
}

/**
 * Validates and normalizes an `updateReport973Profile` input before anything reaches the
 * database. Errors are `BAD_USER_INPUT` naming the offending path.
 *
 * Only shape and format are checked (non-negative amounts, real dates, a size limit and unique ids
 * for the cell overrides, text up to 200 characters). Strings are trimmed and empty ones dropped;
 * unset members are left out of the stored JSON. Whether the answers fit the year, the regime or
 * the form layout is for the report's issues to say.
 */
export function normalizeReport973ProfileInput(
  input: Report973ProfileInput,
): Report973ProfilePatch {
  return compact({
    groupFigures: block(input.groupFigures, {}, normalizeGroupFigures),
    partEBaseline: block(input.partEBaseline, {}, normalizePartEBaseline),
    competitiveEnterprise: block(input.competitiveEnterprise, {}, normalizeCompetitiveEnterprise),
    regulation10: block(input.regulation10, {}, normalizeRegulation10),
    declaration: block(input.declaration, {}, normalizeDeclaration),
    partFInputs: block(input.partFInputs, {}, normalizePartFInputs),
    cellOverrides: block(input.cellOverrides, [], normalizeCellOverrides),
    partDInputs: block(input.partDInputs, {}, normalizePartDInputs),
    rndClassificationOverrides: block(
      input.rndClassificationOverrides,
      [],
      normalizeRndClassificationOverrides,
    ),
  });
}

function asObject<T extends object>(value: unknown): T {
  return (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as T;
}

function asArray<T>(value: unknown): T[] {
  return (Array.isArray(value) ? value : []) as T[];
}

/** What the cumulative Part D read takes of a stored profile row. */
export interface PartDProfileRow {
  year: number;
  partDInputs: unknown;
  rndClassificationOverrides: unknown;
}

/**
 * The Part D profile in force for `year`, from the stored rows of the years up to it (rows of later
 * years are ignored; the order of `rows` does not matter).
 *
 * - **Inputs**, member by member (like the Part E baseline): `unrelatedAbroadQualifying` from the
 *   latest year that stored a value; `knowledgeAcquisitions` from the latest year whose block has
 *   the key, as a whole list, and `toolsInIsraelTaxCategoryIds` the same way. A stored `[]` is a
 *   list (none from that year on) and stops the inheritance; a block without the key, or `{}`,
 *   inherits.
 * - **Classification overrides**: every year's, merged per `(chargeId, taxCategoryId)`; the latest
 *   year's entry replaces an earlier one for the same key as a whole entry (an entry that sets no
 *   member resets the key to the computed values from its year on). Each carries its year.
 */
export function mergePartDProfiles(
  rows: readonly PartDProfileRow[],
  year: number,
): Report973EffectivePartDProfile {
  const sorted = rows.filter(row => row.year <= year).toSorted((a, b) => a.year - b.year);
  const partDInputs: Report973PartDInputsData = {};
  let unrelatedAbroadQualifyingYear: number | null = null;
  let knowledgeAcquisitionsYear: number | null = null;
  let toolsInIsraelTaxCategoryIdsYear: number | null = null;
  const byKey = new Map<string, Report973EffectiveRndClassificationOverride>();
  for (const row of sorted) {
    const inputs = asObject<Report973PartDInputsData>(row.partDInputs);
    if (typeof inputs.unrelatedAbroadQualifying === 'boolean') {
      partDInputs.unrelatedAbroadQualifying = inputs.unrelatedAbroadQualifying;
      unrelatedAbroadQualifyingYear = row.year;
    }
    if (Array.isArray(inputs.knowledgeAcquisitions)) {
      partDInputs.knowledgeAcquisitions = inputs.knowledgeAcquisitions;
      knowledgeAcquisitionsYear = row.year;
    }
    if (Array.isArray(inputs.toolsInIsraelTaxCategoryIds)) {
      partDInputs.toolsInIsraelTaxCategoryIds = inputs.toolsInIsraelTaxCategoryIds;
      toolsInIsraelTaxCategoryIdsYear = row.year;
    }
    for (const entry of asArray<Report973RndClassificationOverrideData>(
      row.rndClassificationOverrides,
    )) {
      byKey.set(`${entry.chargeId}\u0000${entry.taxCategoryId}`, { ...entry, year: row.year });
    }
  }
  return {
    partDInputs,
    unrelatedAbroadQualifyingYear,
    knowledgeAcquisitionsYear,
    toolsInIsraelTaxCategoryIdsYear,
    rndClassificationOverrides: [...byKey.values()],
  };
}

/** Maps a `report_973_profiles` row (or its absence) to the GraphQL `Report973Profile` parent. */
export function mapReport973ProfileRow(
  row: IGetReport973ProfilesByOwnerAndYearsResult | null,
  ownerId: string,
  year: number,
): Report973ProfileProto {
  return {
    ownerId: row?.owner_id ?? ownerId,
    year: row?.year ?? year,
    groupFigures: asObject(row?.group_figures),
    partEBaseline: asObject(row?.part_e_baseline),
    competitiveEnterprise: asObject(row?.competitive_enterprise),
    regulation10: asObject(row?.regulation_10),
    declaration: asObject(row?.declaration),
    partFInputs: asObject(row?.part_f_inputs),
    cellOverrides: asArray(row?.cell_overrides),
    partDInputs: asObject(row?.part_d_inputs),
    rndClassificationOverrides: asArray(row?.rnd_classification_overrides),
    updatedAt: row?.updated_at ?? null,
  };
}

/** `null` for an empty (unset) block, the block otherwise. */
export function emptyToNull<T extends object>(value: T): T | null {
  return Object.keys(value).length === 0 ? null : value;
}

/**
 * Stored cell overrides to the GraphQL list: a number becomes `numberValue`, a string
 * `textValue`; an entry of any other shape is skipped.
 */
export function cellOverridesToGql(
  stored: ReadonlyArray<Report973CellOverrideData>,
): Report973CellOverride[] {
  return stored.flatMap(({ cellId, value }): Report973CellOverride[] => {
    if (typeof value === 'number') {
      return [{ cellId, numberValue: value, textValue: null }];
    }
    if (typeof value === 'string') {
      return [{ cellId, numberValue: null, textValue: value }];
    }
    return [];
  });
}

/** The stored acquisitions to GraphQL. */
function knowledgeAcquisitionsToGql(
  stored: ReadonlyArray<Report973KnowledgeAcquisitionData>,
): Report973KnowledgeAcquisition[] {
  return stored.map(row => ({
    description: row.description ?? null,
    amount: row.amount,
    year: row.year,
    location: row.location,
    qualifying: row.qualifying,
  }));
}

/**
 * The Part D inputs stored on one year's profile to GraphQL; `null` when the block is empty. A
 * member that is not stored is `null` (it inherits); a stored `[]` stays `[]` (none from this year
 * on).
 */
export function partDInputsToGql(stored: Report973PartDInputsData): Report973PartDInputs | null {
  const acquisitions = Array.isArray(stored.knowledgeAcquisitions)
    ? stored.knowledgeAcquisitions
    : null;
  const tools = Array.isArray(stored.toolsInIsraelTaxCategoryIds)
    ? stored.toolsInIsraelTaxCategoryIds
    : null;
  if (stored.unrelatedAbroadQualifying === undefined && acquisitions === null && tools === null) {
    return null;
  }
  return {
    unrelatedAbroadQualifying: stored.unrelatedAbroadQualifying ?? null,
    knowledgeAcquisitions: acquisitions === null ? null : knowledgeAcquisitionsToGql(acquisitions),
    toolsInIsraelTaxCategoryIds: tools === null ? null : [...tools],
  };
}

/**
 * The Part D inputs in force for a year to GraphQL, with the year each member comes from. A member
 * nothing stored up to the year has is `null` (acquisitions: `[]`) with a `null` year.
 */
export function effectivePartDInputsToGql(
  effective: Report973EffectivePartDProfile,
): Report973EffectivePartDInputs {
  return {
    unrelatedAbroadQualifying: effective.partDInputs.unrelatedAbroadQualifying ?? null,
    unrelatedAbroadQualifyingYear: effective.unrelatedAbroadQualifyingYear,
    knowledgeAcquisitions: knowledgeAcquisitionsToGql(
      effective.partDInputs.knowledgeAcquisitions ?? [],
    ),
    knowledgeAcquisitionsYear: effective.knowledgeAcquisitionsYear,
    toolsInIsraelTaxCategoryIds: [...(effective.partDInputs.toolsInIsraelTaxCategoryIds ?? [])],
    toolsInIsraelTaxCategoryIdsYear: effective.toolsInIsraelTaxCategoryIdsYear,
  };
}

/** The stored classification overrides to GraphQL; absent members are `null`. */
export function rndClassificationOverridesToGql(
  stored: ReadonlyArray<Report973RndClassificationOverrideData>,
): Report973RndClassificationOverride[] {
  return stored.map(row => ({
    chargeId: row.chargeId,
    taxCategoryId: row.taxCategoryId,
    row: row.row ?? null,
    location: row.location ?? null,
    qualifying: row.qualifying ?? null,
  }));
}

/**
 * The classification overrides in force for a year to GraphQL: the merged list of
 * `mergePartDProfiles`, each entry with the year it was saved on; absent members are `null`.
 */
export function effectiveRndClassificationOverridesToGql(
  effective: Report973EffectivePartDProfile,
): Report973EffectiveRndClassificationOverrideGql[] {
  return effective.rndClassificationOverrides.map(row => ({
    chargeId: row.chargeId,
    taxCategoryId: row.taxCategoryId,
    row: row.row ?? null,
    location: row.location ?? null,
    qualifying: row.qualifying ?? null,
    year: row.year,
  }));
}

const PG_INSUFFICIENT_PRIVILEGE = '42501';
const PG_CHECK_VIOLATION = '23514';

/**
 * Turns the database errors a profile write can hit into GraphQL errors the caller can act on.
 * Anything else is rethrown as is.
 */
export function translateReport973ProfileWriteError(
  error: unknown,
  ownerId: string,
  year: number,
): unknown {
  const code = (error as { code?: unknown } | null)?.code;
  switch (code) {
    case PG_CHECK_VIOLATION:
      return new GraphQLError('A form 973 profile value is out of range', {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    case PG_INSUFFICIENT_PRIVILEGE:
      return new GraphQLError(
        `Not authorized to change the form 973 profile of business ${ownerId} for ${year}`,
        { extensions: { code: 'FORBIDDEN' } },
      );
    default:
      return error;
  }
}
