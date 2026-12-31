import { randomUUID } from 'node:crypto';
import type { RunRecord as SerializedRunRecord, SourceRunRecord } from '../shared/types.js';
import type { ServerMessage } from '../shared/ws-protocol.js';
import { UploadError } from './graphql/upload-error.js';
import { friendlyTaskError, technicalDetails } from './task-error.js';
import { emptyTaskResult, partialResultOf, type TaskResult } from './task-result.js';

export const ERR_RUN_IN_PROGRESS = 'Run already in progress';

/**
 * Thrown by buildTask when a source is blocked (unknown accounts).
 * Signals runTask to skip task-done and task-error — task-blocked was already emitted.
 */
export class BlockedError extends Error {
  readonly blockedAccounts: string[];
  constructor(blockedAccounts: string[]) {
    super('blocked');
    this.name = 'BlockedError';
    this.blockedAccounts = blockedAccounts;
  }
}

// ── Types ─────────────────────────────────────────────────────────────────────

export type ScrapeTask = {
  sourceId: string;
  nickname: string;
  type: string;
  run: () => Promise<TaskResult>;
};

export type { SourceRunRecord } from '../shared/types.js';
export type RunRecord = Omit<SerializedRunRecord, 'startedAt' | 'completedAt'> & {
  startedAt: Date;
  completedAt: Date;
};

// ── State ─────────────────────────────────────────────────────────────────────

let _running = false;

export function isRunning(): boolean {
  return _running;
}

export function _resetRunState(): void {
  _running = false;
}

// ── Runner ────────────────────────────────────────────────────────────────────

/** How many banks are scraped at the same time when running concurrently. */
export const MAX_CONCURRENT_BANKS = 4;

/**
 * Runs the tasks, keeping their order in the result. Concurrently, the sources of different
 * banks run at the same time (up to `MAX_CONCURRENT_BANKS`), and the sources of one bank still
 * run one after another: two logins to one bank at once can end each other's session, and the
 * banks rate-limit per customer. Otherwise every task waits for the one before it.
 */
export async function runTasks<T>(
  tasks: readonly ScrapeTask[],
  concurrent: boolean,
  runTask: (task: ScrapeTask) => Promise<T>,
): Promise<T[]> {
  const outcomes = new Array<T>(tasks.length);
  const lanes = new Map<string, number[]>();
  for (const [index, task] of tasks.entries()) {
    const lane = concurrent ? task.type : 'all';
    lanes.set(lane, [...(lanes.get(lane) ?? []), index]);
  }
  const queue = [...lanes.values()];
  const worker = async () => {
    for (let lane = queue.shift(); lane; lane = queue.shift()) {
      for (const index of lane) {
        outcomes[index] = await runTask(tasks[index]!);
      }
    }
  };
  const workers = Math.min(concurrent ? MAX_CONCURRENT_BANKS : 1, queue.length);
  await Promise.all(Array.from({ length: workers }, worker));
  return outcomes;
}

export async function startRun(
  tasks: ScrapeTask[],
  concurrent: boolean,
  emit: (msg: ServerMessage) => void,
): Promise<RunRecord> {
  if (_running) throw new Error(ERR_RUN_IN_PROGRESS);
  _running = true;

  const id = randomUUID();
  const startedAt = new Date();
  let errorCount = 0;

  try {
    for (const task of tasks) {
      emit({ type: 'task-pending', sourceId: task.sourceId });
    }

    type TaskOutcome = {
      task: ScrapeTask;
      result: TaskResult;
      status: 'done' | 'error' | 'blocked';
      error?: string;
      blockedAccounts?: string[];
    };

    const runTask = async (task: ScrapeTask): Promise<TaskOutcome> => {
      emit({ type: 'task-running', sourceId: task.sourceId });
      const taskStarted = performance.now();
      try {
        const result = await task.run();
        const durationMs = Math.round(performance.now() - taskStarted);
        console.info(
          `[scrape] ${task.type} "${task.nickname}" done in ${(durationMs / 1000).toFixed(1)}s`,
        );
        emit({
          type: 'task-done',
          sourceId: task.sourceId,
          durationMs,
          inserted: result.inserted,
          skipped: result.skipped,
          insertedIds: result.insertedIds,
          insertedTransactions: result.insertedTransactions,
          changedTransactions: result.changedTransactions,
          businesses: result.businesses,
        });
        return { task, result, status: 'done' };
      } catch (e) {
        // What went through before it stopped is in Accounter, and counts towards the run.
        const partial = partialResultOf(e);
        const result = partial ?? emptyTaskResult();
        const emitPartial = () => {
          if (!partial) return;
          const { insertedIds: _ids, ...totals } = partial;
          emit({ type: 'task-partial', sourceId: task.sourceId, ...totals });
        };
        // task-blocked was already emitted by buildTask — skip task-done and task-error
        if (e instanceof BlockedError) {
          emitPartial();
          return {
            task,
            result,
            status: 'blocked',
            blockedAccounts: e.blockedAccounts,
          };
        }
        errorCount++;
        // Upload errors are the server's answer, written for people; anything else (a Playwright
        // timeout with its call log, say) is put in plain words, and its full text goes along for
        // the developer console.
        const message = e instanceof UploadError ? e.message : friendlyTaskError(e);
        // An upload error is the server's answer, not a crash: its stack only points
        // into the GraphQL client, so show the server's code and hint instead.
        if (e instanceof UploadError) {
          emit({
            type: 'task-error',
            sourceId: task.sourceId,
            message,
            ...(e.details && { details: e.details }),
            ...(e.missingAccounts && { missingAccounts: [...e.missingAccounts] }),
          });
        } else {
          emit({
            type: 'task-error',
            sourceId: task.sourceId,
            message,
            technical: technicalDetails(e),
          });
        }
        emitPartial();
        return {
          task,
          result,
          status: 'error',
          error: message,
        };
      }
    };

    const outcomes = await runTasks(tasks, concurrent, runTask);

    const totalInserted = outcomes.reduce((sum, o) => sum + o.result.inserted, 0);
    const totalSkipped = outcomes.reduce((sum, o) => sum + o.result.skipped, 0);
    const sources: SourceRunRecord[] = outcomes.map(o => ({
      sourceId: o.task.sourceId,
      nickname: o.task.nickname,
      sourceType: o.task.type,
      status: o.status,
      inserted: o.result.inserted,
      skipped: o.result.skipped,
      businesses: o.result.businesses,
      ...(o.error != null && { error: o.error }),
      ...(o.blockedAccounts != null && { blockedAccounts: o.blockedAccounts }),
    }));

    emit({ type: 'run-complete', totalInserted, totalSkipped, errors: errorCount });

    return {
      id,
      startedAt,
      completedAt: new Date(),
      totalInserted,
      totalSkipped,
      errorCount,
      sources,
    };
  } finally {
    _running = false;
  }
}
