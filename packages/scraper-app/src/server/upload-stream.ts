import type { ServerMessage } from '../shared/ws-protocol.js';
import type { ScraperUploadResult } from './graphql/client.js';
import { UploadError } from './graphql/upload-error.js';

/**
 * Uploads a source's months as they are read, while the scraper reads the next one, instead of
 * all of them after the last. The uploads still go one at a time and in the order they were
 * pushed, as they did after the scrape, so the server sees the same sequence.
 *
 * An upload that fails stops the uploads after it, and `push` throws it, so the scrape ends at
 * the next month instead of reading what can no longer be stored. `finish` waits for the queue
 * and returns the totals, or throws the failure carrying what did go through.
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
};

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
      if (failure) {
        const { error } = failure;
        // What went through before the failure is in Accounter, and counts towards the run.
        if (error instanceof UploadError && !error.partialResult && uploads > 0) {
          error.partialResult = totals;
        }
        throw error;
      }
      return totals;
    },
    settle: () => queue,
  };
}
