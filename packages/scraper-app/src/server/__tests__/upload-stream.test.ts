import { describe, expect, it } from 'vitest';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import { UploadError } from '../graphql/upload-error.js';
import { emptyTaskResult, partialResultOf, type TaskResult } from '../task-result.js';
import { createUploadStream } from '../upload-stream.js';

const result = (inserted: number, business = 'biz-1'): TaskResult => ({
  ...emptyTaskResult(),
  inserted,
  insertedIds: Array.from({ length: inserted }, (_, i) => `id-${inserted}-${i}`),
  businesses: [{ id: business, name: business, inserted, skipped: 0 }],
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createUploadStream', () => {
  it('starts an upload as soon as it is pushed, and runs them one at a time, in order', async () => {
    const events: string[] = [];
    const stream = createUploadStream('src', msg => {
      if (msg.type === 'task-month-uploading') events.push(`uploading ${msg.month}`);
      if (msg.type === 'task-month-uploaded') events.push(`uploaded ${msg.month}`);
    });
    const first = deferred<TaskResult>();
    stream.push('2026-01', 3, [() => first.promise]);
    stream.push('2026-02', 1, [async () => result(1)]);
    await Promise.resolve();

    // The first is under way while the scraper would be reading the next month.
    expect(events).toEqual(['uploading 2026-01']);
    first.resolve(result(3));

    const totals = await stream.finish();
    expect(events).toEqual([
      'uploading 2026-01',
      'uploaded 2026-01',
      'uploading 2026-02',
      'uploaded 2026-02',
    ]);
    expect(totals.inserted).toBe(4);
    expect(totals.insertedIds).toHaveLength(4);
  });

  it('stops after a failed upload, refuses more, and throws it with what went through', async () => {
    const emitted: ServerMessage[] = [];
    const stream = createUploadStream('src', msg => emitted.push(msg));
    let thirdRan = false;
    stream.push('2026-01', 2, [async () => result(2)]);
    stream.push('2026-02', 1, [
      async () => {
        throw new UploadError('server said no');
      },
    ]);
    stream.push('2026-03', 1, [
      async () => {
        thirdRan = true;
        return result(1);
      },
    ]);
    await stream.settle();

    expect(thirdRan).toBe(false);
    expect(() => stream.push('2026-04', 1, [async () => result(1)])).toThrow('server said no');
    const failure = await stream.finish().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(UploadError);
    expect((failure as UploadError).partialResult?.inserted).toBe(2);
  });

  it('gives a failure from elsewhere what went through, once the queue is done', async () => {
    const stream = createUploadStream('src', () => {});
    const second = deferred<TaskResult>();
    stream.push('2026-01', 2, [async () => result(2)]);
    stream.push('2026-02', 1, [() => second.promise]);

    const failing = stream.fail(new Error('browser closed'));
    second.resolve(result(1));
    const failure = await failing;

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('browser closed');
    expect(partialResultOf(failure)?.inserted).toBe(3);
  });

  it('gives the failed upload what went through when the scrape stops on it', async () => {
    const stream = createUploadStream('src', () => {});
    stream.push('2026-01', 2, [async () => result(2)]);
    stream.push('2026-02', 1, [
      async () => {
        throw new UploadError('server said no');
      },
    ]);
    await stream.settle();

    // The scraper's next push rethrows the failure, which ends the scrape; the task hands it here.
    let rethrown: unknown;
    try {
      stream.push('2026-03', 1, [async () => result(1)]);
    } catch (error) {
      rethrown = error;
    }
    const failure = await stream.fail(rethrown);

    expect(failure).toBeInstanceOf(UploadError);
    expect(partialResultOf(failure)?.inserted).toBe(2);
  });

  it('uploads a month to each of its businesses as one step', async () => {
    const emitted: ServerMessage[] = [];
    const stream = createUploadStream('src', msg => emitted.push(msg));
    stream.push('2026-01', 5, [async () => result(3, 'biz-1'), async () => result(2, 'biz-2')]);
    stream.push('2026-02', 1, [async () => result(1, 'biz-2')]);

    const totals = await stream.finish();
    expect(emitted.filter(m => m.type === 'task-month-uploaded')).toEqual([
      { type: 'task-month-uploaded', sourceId: 'src', month: '2026-01', inserted: 5, skipped: 0 },
      { type: 'task-month-uploaded', sourceId: 'src', month: '2026-02', inserted: 1, skipped: 0 },
    ]);
    expect(totals.inserted).toBe(6);
    expect(totals.businesses).toEqual([
      { id: 'biz-1', name: 'biz-1', inserted: 3, skipped: 0 },
      { id: 'biz-2', name: 'biz-2', inserted: 3, skipped: 0 },
    ]);
  });

  it("counts a month's first business when the second one's upload fails", async () => {
    const stream = createUploadStream('src', () => {});
    stream.push('2026-01', 5, [
      async () => result(3, 'biz-1'),
      async () => {
        throw new UploadError('server said no');
      },
    ]);
    const failure = await stream.finish().catch((error: unknown) => error);
    expect(partialResultOf(failure)).toMatchObject({
      inserted: 3,
      businesses: [{ id: 'biz-1', inserted: 3 }],
    });
  });

  it('ends a month with nothing to upload as a step of its own', async () => {
    const emitted: ServerMessage[] = [];
    const stream = createUploadStream('src', msg => emitted.push(msg));
    stream.push('2026-01', 0, []);
    await stream.finish();
    expect(emitted.map(m => m.type)).toEqual(['task-month-uploading', 'task-month-uploaded']);
  });

  it('adds nothing to a failure when no upload went through', async () => {
    const failure = await createUploadStream('src', () => {}).fail(new Error('login failed'));
    expect(partialResultOf(failure)).toBeUndefined();
  });

  it('returns empty totals when nothing was pushed', async () => {
    expect(await createUploadStream('src', () => {}).finish()).toEqual(emptyTaskResult());
  });
});
