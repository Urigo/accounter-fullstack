import { GraphQLError } from 'graphql';
import type { Report1344Input } from '../../../__generated__/types.js';
import { currentTenantYear } from '../../../shared/helpers/index.js';
import {
  FORM_1344_COLUMNS,
  FORM_1344_INPUT_ROWS,
  wholeLoss,
  type Form1344Amounts,
  type Form1344CellKey,
} from '../domain/form-1344.js';
import type { IGetReport1344ProfilesByOwnerAndYearsResult } from '../types.js';

/** The first tax year the form can be filled for; the table's CHECK starts here too. */
export const MIN_REPORT_1344_YEAR = 2000;
/** Longest specification of the other losses (the table's CHECK repeats it). */
export const MAX_OTHER_LOSS_DETAILS_LENGTH = 200;
/** Largest amount stored: a sanity bound that keeps JSON numbers exact. */
export const MAX_FORM_1344_AMOUNT = 1e15;

const CELL_KEYS: ReadonlySet<string> = new Set(
  FORM_1344_COLUMNS.flatMap(column => FORM_1344_INPUT_ROWS.map(row => `${column}.${row}`)),
);

function badUserInput(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

/** Throws `BAD_USER_INPUT` unless `year` is a tax year up to the current one. */
export function assertReport1344Year(year: number): void {
  const max = currentTenantYear();
  if (!Number.isInteger(year) || year < MIN_REPORT_1344_YEAR || year > max) {
    throw badUserInput(
      `The tax year of form 1344 must be between ${MIN_REPORT_1344_YEAR} and ${max} (got ${year})`,
    );
  }
}

/** What a save changes: the cells it sets, the cells it clears, and the specification if given. */
export type Report1344ProfilePatch = {
  setAmounts: Form1344Amounts;
  clearAmounts: Form1344CellKey[];
  /** `undefined` keeps the stored text, `null` clears it. */
  otherLossDetails: string | null | undefined;
};

/**
 * Validates a save. A cell that is not named is kept, a null amount clears the typed cell (the form
 * shows the computed amount again), and an amount is rounded to whole shekels as every loss is.
 */
export function normalizeReport1344Input(input: Report1344Input): Report1344ProfilePatch {
  const setAmounts: Form1344Amounts = {};
  const clearAmounts: Form1344CellKey[] = [];
  const seen = new Set<string>();
  for (const { column, row, amount } of input.cells ?? []) {
    const key: Form1344CellKey = `${column}.${row}`;
    if (seen.has(key)) {
      throw badUserInput(`The cell ${key} is given more than once`);
    }
    seen.add(key);
    if (amount == null) {
      clearAmounts.push(key);
      continue;
    }
    if (!Number.isFinite(amount) || amount < 0 || amount > MAX_FORM_1344_AMOUNT) {
      throw badUserInput(
        `The amount of a form 1344 cell must be between 0 and ${MAX_FORM_1344_AMOUNT}: losses are entered as positive amounts`,
      );
    }
    setAmounts[key] = wholeLoss(amount);
  }

  let otherLossDetails: string | null | undefined;
  if (input.otherLossDetails !== undefined) {
    otherLossDetails = input.otherLossDetails?.trim() || null;
    // the length in characters, as the table's CHECK counts it
    if (otherLossDetails && [...otherLossDetails].length > MAX_OTHER_LOSS_DETAILS_LENGTH) {
      throw badUserInput(
        `The details of the other loss must be at most ${MAX_OTHER_LOSS_DETAILS_LENGTH} characters`,
      );
    }
  }
  return { setAmounts, clearAmounts, otherLossDetails };
}

/** The error of a save in a year whose ledger is locked. */
export function lockedYearError(year: number): GraphQLError {
  return new GraphQLError(
    `The year ${year} is locked, so the values of its form 1344 can't be changed`,
    { extensions: { code: 'LOCKED_PERIOD' } },
  );
}

export type Report1344Profile = {
  amounts: Form1344Amounts;
  otherLossDetails: string | null;
};

/** The typed cells of a profile row; nothing typed when there is no row. Unknown keys are ignored. */
export function mapReport1344ProfileRow(
  row: Pick<IGetReport1344ProfilesByOwnerAndYearsResult, 'amounts' | 'other_loss_details'> | null,
): Report1344Profile {
  const stored = row?.amounts;
  const entries =
    stored && typeof stored === 'object' && !Array.isArray(stored) ? Object.entries(stored) : [];
  return {
    amounts: Object.fromEntries(
      entries.filter(([key, amount]) => CELL_KEYS.has(key) && typeof amount === 'number'),
    ) as Form1344Amounts,
    otherLossDetails: row?.other_loss_details ?? null,
  };
}

const PG_INSUFFICIENT_PRIVILEGE = '42501';
const PG_CHECK_VIOLATION = '23514';

/**
 * Turns the database errors a profile write can hit into GraphQL errors the caller can act on. A
 * row-level-security violation means the active business changed after the owner check.
 */
export function translateReport1344ProfileWriteError(error: unknown, year: number): unknown {
  switch ((error as { code?: unknown } | null)?.code) {
    case PG_CHECK_VIOLATION:
      return badUserInput('A value of form 1344 is out of range');
    case PG_INSUFFICIENT_PRIVILEGE:
      return new GraphQLError(`Not authorized to change form 1344 of ${year} for this business`, {
        extensions: { code: 'FORBIDDEN' },
      });
    default:
      return error;
  }
}
