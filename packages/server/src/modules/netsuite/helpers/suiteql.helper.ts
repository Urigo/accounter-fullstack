import type { TimelessDateString } from '../../../shared/types/index.js';
import type { SuiteQlRow } from '../../app-providers/netsuite/schemas.js';

/**
 * Writing SuiteQL text and reading its rows. SuiteQL has no bound parameters over REST, so every
 * value put into a query is checked here first. Values come back as strings, and a column whose
 * value is null is left out of the row.
 */

/**
 * A strict `YYYY-MM-DD`. Stricter than the shared `isTimelessDateString` (which accepts `2026-1-1`
 * and a few other spellings), since dates are written into SuiteQL text.
 */
export function isStrictDate(value: string): value is TimelessDateString {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

export function suiteQlDate(value: string): string {
  if (!isStrictDate(value)) {
    throw new Error(`Not a date: ${value}`);
  }
  return `TO_DATE('${value}', 'YYYY-MM-DD')`;
}

/** Ids for an `IN (…)`: only plain NetSuite internal ids (digits) are accepted, and at least one */
export function suiteQlIds(ids: readonly string[]): string {
  if (ids.length === 0) {
    throw new Error('A SuiteQL query needs at least one id');
  }
  for (const id of ids) {
    if (!/^\d+$/.test(id)) {
      throw new Error(`Not a NetSuite internal id: ${id}`);
    }
  }
  return ids.join(', ');
}

/**
 * What a line of Accounts Payable (`transactionline tl`) still owes, in the currency of the
 * transaction. NetSuite has no amount unpaid for a journal entry until something was paid on it.
 */
export const STILL_OWED = 'COALESCE(tl.foreignamountunpaid, ABS(tl.foreignamount))';

/** SuiteQL takes at most 1,000 values in one `IN (…)` */
export function inChunks<T>(values: readonly T[], size = 1000): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < values.length; start += size) {
    chunks.push(values.slice(start, start + size));
  }
  return chunks;
}

/** A value as a string, or null where SuiteQL left the column out */
export function text(row: SuiteQlRow, column: string): string | null {
  const value = row[column];
  return value === undefined || value === null || value === '' ? null : String(value);
}

export function requiredText(row: SuiteQlRow, column: string): string {
  const value = text(row, column);
  if (value === null) {
    throw new Error(`NetSuite row is missing "${column}"`);
  }
  return value;
}

/** SuiteQL writes booleans as `T` / `F` */
export function flag(row: SuiteQlRow, column: string): boolean {
  return text(row, column) === 'T';
}

export function numeric(row: SuiteQlRow, column: string): number | null {
  const value = text(row, column);
  if (value === null) {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`NetSuite row has "${column}" that is not a number: ${value}`);
  }
  return parsed;
}

export function requiredNumber(row: SuiteQlRow, column: string): number {
  return Number(requiredText(row, column)) === 0 ? 0 : numeric(row, column)!;
}

/** Queries format dates with `TO_CHAR`, since SuiteQL otherwise writes them as the user prefers */
export function date(row: SuiteQlRow, column: string): TimelessDateString {
  const value = requiredText(row, column);
  if (!isStrictDate(value)) {
    throw new Error(`NetSuite row has "${column}" that is not a YYYY-MM-DD date: ${value}`);
  }
  return value;
}

export function optionalDate(row: SuiteQlRow, column: string): TimelessDateString | null {
  const value = text(row, column);
  return value !== null && isStrictDate(value) ? value : null;
}

/** `BUILTIN.DF` names a status with its record type: `Expense Report : Approved by Accounting` */
export function statusName(row: SuiteQlRow, column: string): string | null {
  return text(row, column)?.split(' : ').at(-1) ?? null;
}
