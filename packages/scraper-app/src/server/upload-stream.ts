import type { ServerMessage } from '../shared/ws-protocol.js';
import {
  addTaskResult,
  emptyTaskResult,
  withPartialResult,
  type TaskResult,
} from './task-result.js';

/**
 * Uploads a source's months as they are read, while the scraper reads the next one, instead of
 * all of them after the last. The uploads still go one at a time and in the order they were
 * pushed, as they did after the scrape, so the server sees the same sequence. A month whose cards
 * go to different businesses is one step with one upload for each.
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
    uploads: readonly (() => Promise<TaskResult>)[],
  ) => void;
  finish: () => Promise<TaskResult>;
  /** Waits for the uploads already queued, whatever happened to them. */
  settle: () => Promise<void>;
  /**
   * Waits for the uploads already queued, then hands back `error`, the failure that ended the
   * task, carrying what they stored, for the caller to throw.
   */
  fail: (error: unknown) => Promise<unknown>;
};

export function createUploadStream(
  sourceId: string,
  emit: (msg: ServerMessage) => void,
): UploadStream {
  const totals = emptyTaskResult();
  let queue: Promise<void> = Promise.resolve();
  let failure: { error: unknown } | null = null;

  return {
    push(label, transactionCount, uploads) {
      if (failure) throw failure.error;
      queue = queue.then(async () => {
        if (failure) return;
        emit({ type: 'task-month-uploading', sourceId, month: label, transactionCount });
        const month = emptyTaskResult();
        try {
          for (const upload of uploads) addTaskResult(month, await upload());
          emit({
            type: 'task-month-uploaded',
            sourceId,
            month: label,
            inserted: month.inserted,
            skipped: month.skipped,
          });
        } catch (error) {
          failure = { error };
        }
        // With the failure too: another business's part of the month may be stored already.
        addTaskResult(totals, month);
      });
    },
    async finish() {
      await queue;
      if (failure) throw withPartialResult(failure.error, totals);
      return totals;
    },
    settle: () => queue,
    async fail(error) {
      await queue;
      return withPartialResult(error, totals);
    },
  };
}
