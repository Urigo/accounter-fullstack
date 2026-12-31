import { afterEach, describe, expect, it } from 'vitest';
import { _resetRunState, BlockedError, startRun, type ScrapeTask } from '../scrape-runner.js';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import { UploadError } from '../graphql/upload-error.js';
import type { TaskResult } from '../task-result.js';


function makeTask(
  sourceId: string,
  run: () => Promise<TaskResult> = async () => ({
    inserted: 2,
    skipped: 1,
    insertedIds: ['id-1', 'id-2'],
    insertedTransactions: [],
    changedTransactions: [],
    businesses: [],
  }),
  type = 'poalim',
): ScrapeTask {
  return { sourceId, nickname: sourceId, type, run };
}

afterEach(() => {
  _resetRunState();
});

// ── Sequential ────────────────────────────────────────────────────────────────

describe('sequential mode', () => {
  it('emits pending×2 → running→done task1 → running→done task2 → run-complete', async () => {
    const events: ServerMessage[] = [];
    const emit = (msg: ServerMessage) => events.push(msg);

    await startRun([makeTask('src-1'), makeTask('src-2')], false, emit);

    expect(events[0]).toEqual({ type: 'task-pending', sourceId: 'src-1' });
    expect(events[1]).toEqual({ type: 'task-pending', sourceId: 'src-2' });
    expect(events[2]).toMatchObject({ type: 'task-running', sourceId: 'src-1' });
    expect(events[3]).toMatchObject({ type: 'task-done', sourceId: 'src-1', inserted: 2, skipped: 1 });
    expect(events[4]).toMatchObject({ type: 'task-running', sourceId: 'src-2' });
    expect(events[5]).toMatchObject({ type: 'task-done', sourceId: 'src-2', inserted: 2, skipped: 1 });
    expect(events[6]).toEqual({ type: 'run-complete', totalInserted: 4, totalSkipped: 2, errors: 0 });
    expect(events).toHaveLength(7);
  });

  it('returns a RunRecord with correct totals and timestamps', async () => {
    const before = new Date();
    const record = await startRun([makeTask('src-1')], false, () => {});
    const after = new Date();

    expect(record.id).toMatch(/^[\da-f-]{36}$/);
    expect(record.totalInserted).toBe(2);
    expect(record.totalSkipped).toBe(1);
    expect(record.errorCount).toBe(0);
    expect(record.startedAt >= before).toBe(true);
    expect(record.completedAt <= after).toBe(true);
  });
});

// ── Concurrent ────────────────────────────────────────────────────────────────

describe('concurrent mode', () => {
  const delayed = (): Promise<TaskResult> =>
    new Promise(res =>
      setTimeout(
        () =>
          res({
            inserted: 1,
            skipped: 0,
            insertedIds: ['x'],
            insertedTransactions: [],
            changedTransactions: [],
            businesses: [],
          }),
        20,
      ),
    );

  it('runs different banks at the same time', async () => {
    const events: ServerMessage[] = [];
    const emit = (msg: ServerMessage) => events.push(msg);

    await startRun(
      [makeTask('src-1', delayed, 'poalim'), makeTask('src-2', delayed, 'isracard')],
      true,
      emit,
    );

    const runningIdxs = events.flatMap((e, i) => (e.type === 'task-running' ? [i] : []));
    const doneIdxs = events.flatMap((e, i) => (e.type === 'task-done' ? [i] : []));

    expect(runningIdxs).toHaveLength(2);
    expect(doneIdxs).toHaveLength(2);
    expect(Math.max(...runningIdxs)).toBeLessThan(Math.min(...doneIdxs));
  });

  it('runs the sources of one bank one after another, and reports how long each took', async () => {
    const events: ServerMessage[] = [];
    await startRun(
      [makeTask('src-1', delayed, 'poalim'), makeTask('src-2', delayed, 'poalim')],
      true,
      msg => events.push(msg),
    );

    expect(events.map(e => `${e.type}:${'sourceId' in e ? e.sourceId : ''}`)).toEqual([
      'task-pending:src-1',
      'task-pending:src-2',
      'task-running:src-1',
      'task-done:src-1',
      'task-running:src-2',
      'task-done:src-2',
      'run-complete:',
    ]);
    const done = events.find(e => e.type === 'task-done');
    expect(done && 'durationMs' in done && done.durationMs).toBeGreaterThanOrEqual(15);
  });

  it('keeps the outcomes in the order of the tasks', async () => {
    const slow = () => delayed().then(r => ({ ...r, inserted: 5 }));
    const record = await startRun(
      [makeTask('a', slow, 'poalim'), makeTask('b', undefined, 'isracard')],
      true,
      () => {},
    );
    expect(record.sources.map(s => [s.sourceId, s.inserted])).toEqual([
      ['a', 5],
      ['b', 2],
    ]);
  });

  it('totals reflect both tasks', async () => {
    const record = await startRun(
      [makeTask('src-1'), makeTask('src-2')],
      true,
      () => {},
    );
    expect(record.totalInserted).toBe(4);
    expect(record.totalSkipped).toBe(2);
  });
});

// ── Task error ────────────────────────────────────────────────────────────────

describe('task error handling', () => {
  it('emits task-error when run() throws, other task still completes', async () => {
    const events: ServerMessage[] = [];
    const emit = (msg: ServerMessage) => events.push(msg);

    const failing = makeTask('src-1', async () => {
      throw new Error('Scraper exploded');
    });

    await startRun([failing, makeTask('src-2')], false, emit);

    const taskError = events.find(
      e => e.type === 'task-error' && 'sourceId' in e && e.sourceId === 'src-1',
    );
    expect(taskError).toBeTruthy();
    // A short single-line message of our own is shown as written; the full error goes along.
    expect(taskError).toMatchObject({ message: 'Scraper exploded' });
    expect((taskError as { technical: string }).technical).toMatch(
      /^Error: Scraper exploded\n\s+at /,
    );

    expect(events.some(e => e.type === 'task-done' && 'sourceId' in e && e.sourceId === 'src-2')).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: 'run-complete', errors: 1 });
  });

  it('puts a browser failure in plain words and sends its full text for the console', async () => {
    const events: ServerMessage[] = [];
    const timeout = new Error(
      "locator.click: Timeout 30000ms exceeded.\nCall log:\n  - waiting for locator('button.next')",
    );
    timeout.name = 'TimeoutError';
    const failing = makeTask('src-1', async () => {
      throw timeout;
    });

    await startRun([failing], false, msg => events.push(msg));

    const taskError = events.find(e => e.type === 'task-error') as {
      message: string;
      technical: string;
    };
    expect(taskError.message).toMatch(/^The website didn't reach the expected page in time\./);
    expect(taskError.message).not.toContain('locator');
    expect(taskError.technical).toContain("waiting for locator('button.next')");
    expect(events.at(-1)).toMatchObject({ type: 'run-complete', errors: 1 });
  });

  it('sends an upload error with its details and without a stack', async () => {
    const events: ServerMessage[] = [];
    const failing = makeTask('src-1', async () => {
      throw new UploadError('uploadPoalimIlsTransactions failed: denied', 'Code: DB_PERMISSION_DENIED');
    });

    await startRun([failing], false, msg => events.push(msg));

    const taskError = events.find(e => e.type === 'task-error');
    expect(taskError).toEqual({
      type: 'task-error',
      sourceId: 'src-1',
      message: 'uploadPoalimIlsTransactions failed: denied',
      details: 'Code: DB_PERMISSION_DENIED',
    });
  });

  it('sends the accounts an upload was refused for as not set up', async () => {
    const events: ServerMessage[] = [];
    const missingAccounts = [
      {
        businessId: 'business-1',
        accounts: [
          {
            type: 'CREDIT_CARD' as const,
            number: '1234',
            bankNumber: null,
            branchNumber: null,
            currencies: ['ILS'],
            suggestedName: 'Leumi card 1234',
            reason: 'NOT_SET_UP' as const,
          },
        ],
      },
    ];
    const failing = makeTask('src-1', async () => {
      throw new UploadError('1 account is not set up', 'Code: ACCOUNT_NOT_SET_UP', {
        missingAccounts,
      });
    });

    await startRun([failing], false, msg => events.push(msg));

    expect(events.find(e => e.type === 'task-error')).toEqual({
      type: 'task-error',
      sourceId: 'src-1',
      message: '1 account is not set up',
      details: 'Code: ACCOUNT_NOT_SET_UP',
      missingAccounts,
    });
  });

  it('counts what a task uploaded before an upload error failed it', async () => {
    const events: ServerMessage[] = [];
    const failing = makeTask('src-1', async () => {
      const error = new UploadError('1 account is not set up', 'Code: ACCOUNT_NOT_SET_UP');
      error.partialResult = {
        inserted: 5,
        skipped: 2,
        insertedIds: ['a'],
        insertedTransactions: [],
        changedTransactions: [],
        businesses: [],
      };
      throw error;
    });

    const record = await startRun([failing, makeTask('src-2')], false, msg => events.push(msg));

    expect(record.totalInserted).toBe(7);
    expect(record.totalSkipped).toBe(3);
    expect(record.sources[0]).toMatchObject({ status: 'error', inserted: 5, skipped: 2 });
    expect(events.find(e => e.type === 'run-complete')).toMatchObject({ totalInserted: 7 });
  });

  it('counts what a task uploaded before any other error failed it', async () => {
    const failing = makeTask('src-1', async () => {
      const error = new Error('browser closed') as Error & { partialResult?: TaskResult };
      error.partialResult = {
        inserted: 4,
        skipped: 1,
        insertedIds: ['a'],
        insertedTransactions: [],
        changedTransactions: [],
        businesses: [],
      };
      throw error;
    });

    const record = await startRun([failing], false, () => {});

    expect(record.totalInserted).toBe(4);
    expect(record.sources[0]).toMatchObject({ status: 'error', inserted: 4, skipped: 1 });
  });

  it('counts what a task uploaded before an account blocked it', async () => {
    const blocked = makeTask('src-1', async () => {
      const error = new BlockedError(['1234']) as BlockedError & { partialResult?: TaskResult };
      error.partialResult = {
        inserted: 3,
        skipped: 0,
        insertedIds: ['a'],
        insertedTransactions: [],
        changedTransactions: [],
        businesses: [],
      };
      throw error;
    });

    const record = await startRun([blocked], false, () => {});

    expect(record.totalInserted).toBe(3);
    expect(record.sources[0]).toMatchObject({ status: 'blocked', inserted: 3 });
  });

  it('sends what a task stored before it stopped, right after what stopped it', async () => {
    const events: ServerMessage[] = [];
    const totals = {
      inserted: 1,
      skipped: 4,
      insertedTransactions: [
        { id: 'a', date: null, description: 'Coffee', amount: '-12', account: null, chargeId: null },
      ],
      changedTransactions: [],
      businesses: [{ id: 'biz-1', name: 'Example Ltd', inserted: 1, skipped: 4 }],
    };
    const partialResult: TaskResult = { ...totals, insertedIds: ['a'] };
    const stopped = (sourceId: string, error: Error) =>
      makeTask(sourceId, async () => {
        throw error;
      });

    await startRun(
      [
        stopped('failed', Object.assign(new Error('browser closed'), { partialResult })),
        stopped('blocked', Object.assign(new BlockedError(['1234']), { partialResult })),
        stopped('nothing-stored', new Error('browser closed')),
      ],
      false,
      msg => events.push(msg),
    );

    const ends = events.filter(e => e.type === 'task-error' || e.type === 'task-partial');
    expect(ends).toMatchObject([
      { type: 'task-error', sourceId: 'failed' },
      { type: 'task-partial', sourceId: 'failed', ...totals },
      { type: 'task-partial', sourceId: 'blocked', ...totals },
      { type: 'task-error', sourceId: 'nothing-stored' },
    ]);
  });

  it('run-complete totals reflect only the successful task', async () => {
    const record = await startRun(
      [
        makeTask('src-1', async () => {
          throw new Error('fail');
        }),
        makeTask('src-2'),
      ],
      false,
      () => {},
    );
    expect(record.totalInserted).toBe(2); // only src-2
    expect(record.totalSkipped).toBe(1);
  });
});

// ── In-progress guard ─────────────────────────────────────────────────────────

describe('in-progress guard', () => {
  it('throws when called while a run is already in progress', async () => {
    const neverResolves = (): Promise<TaskResult> => new Promise(_r => {});

    // Start a run that never finishes (don't await it)
    const firstRun = startRun([makeTask('src-1', neverResolves)], false, () => {});

    // Second call should reject immediately because _running is already true
    await expect(startRun([makeTask('src-2')], false, () => {})).rejects.toThrow(
      'Run already in progress',
    );

    // Cleanup: _resetRunState is called in afterEach, firstRun hangs but that's OK
    void firstRun;
  });
});
