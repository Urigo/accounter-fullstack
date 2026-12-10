import { GraphQLError } from 'graphql';
import type {
  Report973CellOverride,
  Report973CellOverrideInput,
  Report973CompetitiveEnterpriseInput,
  Report973DeclarationInput,
  Report973GroupFiguresInput,
  Report973PartEBaselineInput,
  Report973PartFInputsInput,
  Report973ProfileInput,
  Report973Regulation10Input,
} from '../../../__generated__/types.js';
import { currentTenantYear } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type {
  IGetReport973ProfilesByOwnerAndYearsResult,
  Report973CellOverrideData,
  Report973CompetitiveEnterpriseData,
  Report973DeclarationData,
  Report973GroupFiguresData,
  Report973PartEBaselineData,
  Report973PartFInputsData,
  Report973ProfileProto,
  Report973Regulation10Data,
} from '../types.js';

/** The first tax year of the technological-enterprise regime; the table's CHECK starts here too. */
export const MIN_REPORT_973_YEAR = 2017;
/** Most cell overrides one profile stores (the table's CHECK repeats it). */
export const MAX_CELL_OVERRIDES = 200;
/** Longest free text stored (signer, role, a text override). */
export const MAX_PROFILE_TEXT_LENGTH = 200;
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
  });
}

function asObject<T extends object>(value: unknown): T {
  return (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as T;
}

function asArray<T>(value: unknown): T[] {
  return (Array.isArray(value) ? value : []) as T[];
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
