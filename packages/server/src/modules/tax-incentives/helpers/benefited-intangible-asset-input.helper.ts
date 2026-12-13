import { GraphQLError } from 'graphql';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { BenefitedIntangibleAssetKind, BenefitedIntangibleAssetProto } from '../types.js';
import {
  MAX_TAX_INCENTIVE_YEAR,
  MIN_TAX_INCENTIVE_YEAR,
} from './tax-incentive-regime-input.helper.js';

/** The longest description and product group label stored (DB CHECKs). */
export const MAX_ASSET_DESCRIPTION_LENGTH = 1000;
export const MAX_ASSET_PRODUCT_GROUP_LENGTH = 200;

/** The editable fields of an asset as GraphQL delivers them (`BenefitedIntangibleAssetInput`). */
export interface RawBenefitedIntangibleAssetInput {
  kind: BenefitedIntangibleAssetKind;
  description: string;
  developmentStartDate: TimelessDateString;
  fromYear: number;
  toYear?: number | null;
  productGroup?: string | null;
  openingQualifyingRd?: number | null;
  openingTotalRd?: number | null;
  openingAsOfYear?: number | null;
}

/** An asset as the resolver hands it to the provider: validated and normalized. */
export type BenefitedIntangibleAssetRowInput = Omit<
  BenefitedIntangibleAssetProto,
  'id' | 'ownerId'
>;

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

/** A shekel amount: finite, not negative, rounded to the agorot the column keeps. */
function normalizeAmount(value: number | null | undefined, name: string): number {
  if (value === null || value === undefined) {
    return 0;
  }
  if (!Number.isFinite(value) || value < 0) {
    throw badUserInput(`${name} must be an amount of 0 or more (got ${value})`);
  }
  return Math.round(value * 100) / 100;
}

/**
 * Validates and normalizes an asset input, mirroring the table's CHECKs so a caller gets a clear
 * message instead of a database error:
 *
 * - `description` is trimmed, not empty, at most {@link MAX_ASSET_DESCRIPTION_LENGTH} characters;
 *   `productGroup` is trimmed, empty means no election, at most {@link MAX_ASSET_PRODUCT_GROUP_LENGTH};
 * - `developmentStartDate` is a real date; the years are within the table's range and `toYear` is
 *   not before `fromYear`;
 * - the opening amounts are not negative (empty means 0, rounded to 2 decimals), the qualifying
 *   amount does not exceed the total one, and an amount above 0 needs `openingAsOfYear` (the
 *   year the balance is as of; a balance of 0 may leave it empty).
 *
 * Throws `BAD_USER_INPUT` with the first problem found.
 */
export function normalizeBenefitedIntangibleAssetInput(
  input: RawBenefitedIntangibleAssetInput,
): BenefitedIntangibleAssetRowInput {
  const description = input.description.trim();
  if (description === '') {
    throw badUserInput('description cannot be empty');
  }
  if (description.length > MAX_ASSET_DESCRIPTION_LENGTH) {
    throw badUserInput(`description can have at most ${MAX_ASSET_DESCRIPTION_LENGTH} characters`);
  }
  const productGroup = input.productGroup?.trim() || null;
  if (productGroup !== null && productGroup.length > MAX_ASSET_PRODUCT_GROUP_LENGTH) {
    throw badUserInput(
      `productGroup can have at most ${MAX_ASSET_PRODUCT_GROUP_LENGTH} characters`,
    );
  }
  assertDate(input.developmentStartDate, 'developmentStartDate');
  assertYear(input.fromYear, 'fromYear');
  const toYear = input.toYear ?? null;
  if (toYear !== null) {
    assertYear(toYear, 'toYear');
    if (toYear < input.fromYear) {
      throw badUserInput(`toYear (${toYear}) cannot be before fromYear (${input.fromYear})`);
    }
  }
  const openingQualifyingRd = normalizeAmount(input.openingQualifyingRd, 'openingQualifyingRd');
  const openingTotalRd = normalizeAmount(input.openingTotalRd, 'openingTotalRd');
  if (openingQualifyingRd > openingTotalRd) {
    throw badUserInput(
      `openingQualifyingRd (${openingQualifyingRd}) cannot exceed openingTotalRd (${openingTotalRd})`,
    );
  }
  const openingAsOfYear = input.openingAsOfYear ?? null;
  if (openingAsOfYear !== null) {
    assertYear(openingAsOfYear, 'openingAsOfYear');
  } else if (openingTotalRd > 0) {
    throw badUserInput('openingAsOfYear is required when an opening amount is above 0');
  }
  return {
    kind: input.kind,
    description,
    developmentStartDate: input.developmentStartDate,
    fromYear: input.fromYear,
    toYear,
    productGroup,
    openingQualifyingRd,
    openingTotalRd,
    openingAsOfYear,
  };
}

const PG_CHECK_VIOLATION = '23514';
const PG_INSUFFICIENT_PRIVILEGE = '42501';

function pgErrorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Turns the database errors an asset write can hit into GraphQL errors the caller can act on,
 * instead of leaking the raw Postgres message. Anything else is rethrown as is.
 */
export function translateBenefitedIntangibleAssetWriteError(
  error: unknown,
  ownerId: string,
): unknown {
  switch (pgErrorCode(error)) {
    case PG_CHECK_VIOLATION:
      return badUserInput('A benefited intangible asset value is out of range');
    case PG_INSUFFICIENT_PRIVILEGE:
      return new GraphQLError(
        `Not authorized to change the benefited intangible assets of business ${ownerId}`,
        { extensions: { code: 'FORBIDDEN' } },
      );
    default:
      return error;
  }
}
