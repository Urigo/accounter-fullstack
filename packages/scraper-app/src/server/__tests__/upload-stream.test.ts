import { describe, expect, it } from 'vitest';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import type { ScraperUploadResult } from '../graphql/client.js';
import { UploadError } from '../graphql/upload-error.js';
import { createUploadStream, emptyUploadResult } from '../upload-stream.js';

const result = (inserted: number): ScraperUploadResult => ({
  ...emptyUploadResult(),
  inserted,
  insertedIds: Array.from({ length: inserted }, (_, i) => `id-${inserted}-${i}`),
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
    const first = deferred<ScraperUploadResult>();
    stream.push('2026-01', 3, () => first.promise);
    stream.push('2026-02', 1, async () => result(1));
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
    stream.push('2026-01', 2, async () => result(2));
    stream.push('2026-02', 1, async () => {
      throw new UploadError('server said no');
    });
    stream.push('2026-03', 1, async () => {
      thirdRan = true;
      return result(1);
    });
    await stream.settle();

    expect(thirdRan).toBe(false);
    expect(() => stream.push('2026-04', 1, async () => result(1))).toThrow('server said no');
    const failure = await stream.finish().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(UploadError);
    expect((failure as UploadError).partialResult?.inserted).toBe(2);
  });

  it('returns empty totals when nothing was pushed', async () => {
    expect(await createUploadStream('src', () => {}).finish()).toEqual(emptyUploadResult());
  });
});
