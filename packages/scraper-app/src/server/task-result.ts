import type { BusinessTotals } from '../shared/types.js';
import type { RowOrigin } from '../shared/ws-protocol.js';
import type { ScraperUploadResult } from './graphql/client.js';

type InsertedRow = ScraperUploadResult['insertedTransactions'][number];
type ChangedRow = ScraperUploadResult['changedTransactions'][number];

/** Where a row went, and where it came from. */
type RowMarks = RowOrigin & { businessId?: string };

/** What a task stored: the results of all its uploads, each row marked with its business. */
export type TaskResult = {
  inserted: number;
  skipped: number;
  insertedIds: string[];
  insertedTransactions: (InsertedRow & RowMarks)[];
  changedTransactions: (ChangedRow & RowMarks)[];
  businesses: BusinessTotals[];
};

export function emptyTaskResult(): TaskResult {
  return {
    inserted: 0,
    skipped: 0,
    insertedIds: [],
    insertedTransactions: [],
    changedTransactions: [],
    businesses: [],
  };
}

/** Adds `result` to `total`, in place. */
export function addTaskResult(total: TaskResult, result: TaskResult): void {
  total.inserted += result.inserted;
  total.skipped += result.skipped;
  total.insertedIds.push(...result.insertedIds);
  total.insertedTransactions.push(...result.insertedTransactions);
  total.changedTransactions.push(...result.changedTransactions);
  for (const { id, name, inserted, skipped } of result.businesses) {
    const known = total.businesses.find(b => b.id === id);
    if (known) {
      known.inserted += inserted;
      known.skipped += skipped;
    } else {
      total.businesses.push({ id, name, inserted, skipped });
    }
  }
}

/** What a task stored before `error` ended it, when some of its uploads went through. */
export function partialResultOf(error: unknown): TaskResult | undefined {
  return error instanceof Error
    ? (error as Error & { partialResult?: TaskResult }).partialResult
    : undefined;
}

/**
 * Puts `result`, what a task stored before `error` ended it, on `error` and returns it to
 * rethrow, unless nothing was stored or `error` carries a result already. The run's totals and
 * history count those rows, which are in Accounter; the error keeps its own name and message, so
 * the UI says what went wrong.
 */
export function withPartialResult<E>(error: E, result: TaskResult): E {
  if (result.businesses.length > 0 && error instanceof Error && !partialResultOf(error)) {
    (error as Error & { partialResult?: TaskResult }).partialResult = result;
  }
  return error;
}
