import type { ServerMessage } from '../shared/ws-protocol.js';
import type { ScraperUploadResult } from './graphql/client.js';

/**
 * Uploads a source's months as they are read, while the scraper reads the next one, instead of
 * all of them after the last. The uploads still go one at a time and in the order they were
 * pushed, as they did after the scrape, so the server sees the same sequence.
 *
 * An upload that fails stops the uploads after it, and `push` throws it, so the scrape ends at
 * the next month instead of reading what can no longer be stored. `finish` waits for the queue
 * and returns the totals, or throws the failure carrying what did go through. `fail` does the
 * same for a task that something else ended (the scraper, the browser, a blocked account) after
 * some of its months were stored.
 */
export type UploadStream = {
  push: (
    label: string,
    transactionCount: number,
    upload: () => Promise<ScraperUploadResult>,
  ) => void;
  finish: () => Promise<ScraperUploadResult>;
  /** Waits for the uploads already queued, whatever happened to them. */
  settle: () => Promise<void>;
  /**
   * Waits for the uploads already queued, then hands back `error`, the failure that ended the
   * task, carrying what they stored, for the caller to throw.
   */
  fail: (error: unknown) => Promise<unknown>;
};

/** What a task stored before `error` ended it, when some of its uploads went through. */
export function partialResultOf(error: unknown): ScraperUploadResult | undefined {
  return error instanceof Error
    ? (error as Error & { partialResult?: ScraperUploadResult }).partialResult
    : undefined;
}

/**
 * Puts `result`, what a task stored before `error` ended it, on `error` unless it carries one
 * already, and returns `error` to rethrow. For a task that uploads without a stream (a browser
 * that closed after the accounts uploaded, say); the error keeps its own name and message, so the
 * task row says what went wrong.
 */
export function withPartialResult<E>(error: E, result: ScraperUploadResult): E {
  if (error instanceof Error && !partialResultOf(error)) {
    (error as Error & { partialResult?: ScraperUploadResult }).partialResult = result;
  }
  return error;
}

export function emptyUploadResult(): ScraperUploadResult {
  return {
    inserted: 0,
    skipped: 0,
    insertedIds: [],
    insertedTransactions: [],
    changedTransactions: [],
  };
}

export function createUploadStream(
  sourceId: string,
  emit: (msg: ServerMessage) => void,
): UploadStream {
  const totals = emptyUploadResult();
  let queue: Promise<void> = Promise.resolve();
  let failure: { error: unknown } | null = null;
  let uploads = 0;

  // What went through before the failure is in Accounter, and counts towards the run.
  const withTotals = (error: unknown): unknown => {
    if (uploads > 0 && error instanceof Error && !partialResultOf(error)) {
      (error as Error & { partialResult?: ScraperUploadResult }).partialResult = totals;
    }
    return error;
  };

  return {
    push(label, transactionCount, upload) {
      if (failure) throw failure.error;
      queue = queue.then(async () => {
        if (failure) return;
        emit({ type: 'task-month-uploading', sourceId, month: label, transactionCount });
        try {
          const result = await upload();
          emit({
            type: 'task-month-uploaded',
            sourceId,
            month: label,
            inserted: result.inserted,
            skipped: result.skipped,
          });
          uploads++;
          totals.inserted += result.inserted;
          totals.skipped += result.skipped;
          totals.insertedIds.push(...result.insertedIds);
          totals.insertedTransactions.push(...(result.insertedTransactions ?? []));
          totals.changedTransactions.push(...(result.changedTransactions ?? []));
        } catch (error) {
          failure = { error };
        }
      });
    },
    async finish() {
      await queue;
      if (failure) throw withTotals(failure.error);
      return totals;
    },
    settle: () => queue,
    async fail(error) {
      await queue;
      return withTotals(error);
    },
  };
}
