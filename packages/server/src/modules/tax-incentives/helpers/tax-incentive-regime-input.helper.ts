import { GraphQLError } from 'graphql';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type {
  DevelopmentArea,
  TaxIncentiveApprovalAuthority,
  TaxIncentiveApprovalStatus,
  TaxIncentiveRegimeProto,
  TaxIncentiveRegimeType,
} from '../types.js';

/** Tax years the table accepts (DB CHECKs on `from_year`, `to_year` and `election_year`). */
export const MIN_TAX_INCENTIVE_YEAR = 1959;
export const MAX_TAX_INCENTIVE_YEAR = 2100;

/** The longest ruling reference stored. */
export const MAX_TAX_RULING_REFERENCE_LENGTH = 500;

/** The editable fields of a regime as GraphQL delivers them (`TaxIncentiveRegimeInput`). */
export interface RawTaxIncentiveRegimeInput {
  regime: TaxIncentiveRegimeType;
  isIndustrial: boolean;
  developmentArea?: DevelopmentArea | null;
  areaAShare?: number | null;
  fromYear: number;
  toYear?: number | null;
  electionYear?: number | null;
  form908FiledOn?: TimelessDateString | null;
  noticeDate?: TimelessDateString | null;
  taxRulingReference?: string | null;
  approvalStatus?: TaxIncentiveApprovalStatus | null;
  approvalAuthority?: TaxIncentiveApprovalAuthority | null;
  approvalDate?: TimelessDateString | null;
}

/** A regime as the resolver hands it to the provider: validated and normalized. */
export type TaxIncentiveRegimeRowInput = Omit<TaxIncentiveRegimeProto, 'id' | 'ownerId'>;

function badUserInput(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

function assertYear(year: number, name: string): void {
  if (!Number.isInteger(year) || year < MIN_TAX_INCENTIVE_YEAR || year > MAX_TAX_INCENTIVE_YEAR) {
    throw badUserInput(
      `${name} must be a year between ${MIN_TAX_INCENTIVE_YEAR} and ${MAX_TAX_INCENTIVE_YEAR} (got ${year})`,
    );
  }
}

/** A real calendar date in `YYYY-MM-DD` form. */
function assertDate(value: string, name: string): void {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) {
    const [, y, m, d] = match.map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d) {
      return;
    }
  }
  throw badUserInput(`${name} must be a date in YYYY-MM-DD form (got "${value}")`);
}

/**
 * Validates and normalizes a regime input: years within the table's range, `toYear` not before
 * `fromYear`, real dates, a trimmed ruling reference (empty = not set), and the form 973 fields:
 *
 * - `areaAShare` (percent, rounded to the 2 decimals the column keeps) is required for a
 *   `DISTRIBUTED` development area, between 0 and 100 inclusive (a degenerate 0 or 100 is the
 *   accountant's call, not rejected), and rejected for any other area: it means nothing there.
 * - `approvalAuthority` and `approvalDate` describe a received approval, so they are rejected
 *   unless `approvalStatus` is `RECEIVED` (the database enforces the same). With `RECEIVED` both
 *   are optional here: the approval may be known before its authority or date are filled in, and
 *   form 973 raises the gap as an issue rather than blocking the save.
 *
 * Throws `BAD_USER_INPUT` with the first problem found. Overlap with another row of the same
 * regime is not checked here: the database constraint decides it (see `translateTaxIncentiveWriteError`).
 */
export function normalizeTaxIncentiveRegimeInput(
  input: RawTaxIncentiveRegimeInput,
): TaxIncentiveRegimeRowInput {
  assertYear(input.fromYear, 'fromYear');
  const toYear = input.toYear ?? null;
  if (toYear !== null) {
    assertYear(toYear, 'toYear');
    if (toYear < input.fromYear) {
      throw badUserInput(`toYear (${toYear}) cannot be before fromYear (${input.fromYear})`);
    }
  }
  const electionYear = input.electionYear ?? null;
  if (electionYear !== null) {
    assertYear(electionYear, 'electionYear');
    // the benefited-enterprise election happens within the regime's years (form 1214 code 102 = 2
    // is derived from it)
    if (
      input.regime === 'BENEFITED_ENTERPRISE' &&
      (electionYear < input.fromYear || (toYear !== null && electionYear > toYear))
    ) {
      throw badUserInput(
        `electionYear (${electionYear}) of a benefited enterprise must be within its years (${input.fromYear}-${toYear ?? ''})`,
      );
    }
  }
  const form908FiledOn = input.form908FiledOn ?? null;
  if (form908FiledOn !== null) {
    assertDate(form908FiledOn, 'form908FiledOn');
  }
  const noticeDate = input.noticeDate ?? null;
  if (noticeDate !== null) {
    assertDate(noticeDate, 'noticeDate');
  }
  const taxRulingReference = input.taxRulingReference?.trim() || null;
  if (taxRulingReference && taxRulingReference.length > MAX_TAX_RULING_REFERENCE_LENGTH) {
    throw badUserInput(
      `taxRulingReference can have at most ${MAX_TAX_RULING_REFERENCE_LENGTH} characters`,
    );
  }
  const developmentArea = input.developmentArea ?? null;
  const areaAShare = normalizeAreaAShare(developmentArea, input.areaAShare ?? null);
  const approvalStatus = input.approvalStatus ?? null;
  const approvalAuthority = input.approvalAuthority ?? null;
  const approvalDate = input.approvalDate ?? null;
  if (approvalDate !== null) {
    assertDate(approvalDate, 'approvalDate');
  }
  if (approvalStatus !== 'RECEIVED' && (approvalAuthority !== null || approvalDate !== null)) {
    throw badUserInput(
      'approvalAuthority and approvalDate are only accepted when approvalStatus is RECEIVED',
    );
  }
  return {
    regime: input.regime,
    isIndustrial: input.isIndustrial,
    developmentArea,
    areaAShare,
    fromYear: input.fromYear,
    toYear,
    electionYear,
    form908FiledOn,
    noticeDate,
    taxRulingReference,
    approvalStatus,
    approvalAuthority,
    approvalDate,
  };
}

/** The area A share: required (0-100) for a `DISTRIBUTED` area, rejected for any other. */
function normalizeAreaAShare(
  developmentArea: DevelopmentArea | null,
  areaAShare: number | null,
): number | null {
  if (developmentArea !== 'DISTRIBUTED') {
    if (areaAShare !== null) {
      throw badUserInput('areaAShare is only accepted when developmentArea is DISTRIBUTED');
    }
    return null;
  }
  if (areaAShare === null) {
    throw badUserInput('areaAShare is required when developmentArea is DISTRIBUTED');
  }
  if (!Number.isFinite(areaAShare) || areaAShare < 0 || areaAShare > 100) {
    throw badUserInput(`areaAShare must be a percentage between 0 and 100 (got ${areaAShare})`);
  }
  return Math.round(areaAShare * 100) / 100;
}

/** Postgres error codes a regime write translates into user-facing errors. */
const PG_EXCLUSION_VIOLATION = '23P01';
const PG_CHECK_VIOLATION = '23514';
const PG_INSUFFICIENT_PRIVILEGE = '42501';

function pgErrorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Turns the database errors a regime write can hit into GraphQL errors the caller can act on,
 * instead of leaking the raw Postgres message. Anything else is rethrown as is.
 */
export function translateTaxIncentiveWriteError(error: unknown, ownerId: string): unknown {
  switch (pgErrorCode(error)) {
    case PG_EXCLUSION_VIOLATION:
      return badUserInput(
        'Another row of the same regime already covers some of these years: rows of one regime cannot overlap',
      );
    case PG_CHECK_VIOLATION:
      return badUserInput('A regime value is out of range');
    case PG_INSUFFICIENT_PRIVILEGE:
      return new GraphQLError(
        `Not authorized to change the tax incentive regimes of business ${ownerId}`,
        { extensions: { code: 'FORBIDDEN' } },
      );
    default:
      return error;
  }
}
