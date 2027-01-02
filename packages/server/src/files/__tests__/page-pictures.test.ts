import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawPage, type DrawableFile } from '../page-pictures.js';
import { StorageError, type OpenedFile } from '../storage.js';

/** What the server asks the service that draws pages, and what it makes of the answers. */

const env = { pagePicturesUrl: 'http://pictures.test:4010' };
const CONTENT = '%PDF-1.7 made up';
const PICTURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

const opened = (size: number | null = CONTENT.length): OpenedFile => ({
  body: new Response(CONTENT).body!,
  size,
});

/** One that nothing is known about yet, of a business with no other. */
const newFile = (file: Partial<DrawableFile> = {}): DrawableFile => ({
  ownerId: randomUUID(),
  key: randomUUID(),
  open: async () => opened(),
  ...file,
});

const answering = (...answers: (() => Response | Promise<Response>)[]) => {
  const last = answers.at(-1)!;
  return vi.fn<typeof fetch>(async () => (answers.shift() ?? last)());
};
const drawn = () => new Response(PICTURE, { headers: { 'x-page-count': '3' } });
const refused = (status: number, error: string, headers: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers });

/** Gives up when it is told to, as `fetch` does, and otherwise never. */
const neverAnswering = () =>
  vi.fn<typeof fetch>(
    (_, init) =>
      new Promise((_, reject) => {
        const signal = init?.signal;
        signal?.addEventListener('abort', () => reject(signal.reason as Error));
      }),
  );

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a picture of a page', () => {
  it('is drawn from the whole file', async () => {
    const fetchImpl = answering(drawn);
    const page = await drawPage(env, newFile(), 2, { fetchImpl });
    expect(page?.pages).toBe(3);
    expect(Buffer.from(page!.picture!)).toEqual(Buffer.from(PICTURE));

    const [address, init] = fetchImpl.mock.calls[0]!;
    expect(String(address)).toBe('http://pictures.test:4010/pages/2');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(Buffer.from(init!.body as ArrayBuffer).toString()).toBe(CONTENT);
  });

  it('can be smaller', async () => {
    const fetchImpl = answering(drawn);
    await drawPage(env, newFile(), 1, { fetchImpl, dpi: 150 });
    expect(String(fetchImpl.mock.calls[0]![0])).toBe('http://pictures.test:4010/pages/1?dpi=150');
  });

  it.each([
    [404, 'NO_SUCH_PAGE'],
    [413, 'TOO_LARGE'],
    [415, 'UNKNOWN_KIND'],
    [422, 'DAMAGED'],
    [422, 'LOCKED'],
    [422, 'TOO_SLOW'],
  ])('is not there, and it says why: %i %s', async (status, reason) => {
    const fetchImpl = answering(() => refused(status, reason));
    expect(await drawPage(env, newFile(), 1, { fetchImpl })).toEqual({
      picture: null,
      reason,
      pages: null,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('comes with the number of pages also when there is no such page', async () => {
    const fetchImpl = answering(() => refused(404, 'NO_SUCH_PAGE', { 'x-page-count': '2' }));
    expect(await drawPage(env, newFile(), 9, { fetchImpl })).toMatchObject({ pages: 2 });
  });

  it('is not asked for where nobody draws, nor of a file that is not there or too large', async () => {
    const fetchImpl = answering(drawn);
    const open = vi.fn(async () => opened());
    expect(
      await drawPage({ pagePicturesUrl: null }, newFile({ open }), 1, { fetchImpl }),
    ).toEqual({ picture: null, reason: 'NOT_SET_UP', pages: null });
    expect(open).not.toHaveBeenCalled();

    expect(await drawPage(env, newFile({ open: async () => null }), 1, { fetchImpl })).toBeNull();

    const large = opened(50 * 2 ** 20 + 1);
    expect(
      await drawPage(env, newFile({ open: async () => large }), 1, { fetchImpl }),
    ).toMatchObject({ reason: 'TOO_LARGE' });
    // The rest of it is not left waiting at the storage.
    expect(await large.body.getReader().read()).toEqual({ done: true, value: undefined });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('a page that cannot be drawn', () => {
  it('is not tried again within the hour', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const pass = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);
    const open = vi.fn(async () => opened());
    const fetchImpl = answering(() => refused(422, 'LOCKED'));
    const file = newFile({ open });

    const answer = await drawPage(env, file, 1, { fetchImpl });
    pass(59);
    expect(await drawPage(env, file, 1, { fetchImpl })).toEqual(answer);
    expect(open).toHaveBeenCalledTimes(1);

    pass(2);
    await drawPage(env, file, 1, { fetchImpl });
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('says nothing about other pages and sizes, or about other files', async () => {
    const file = newFile();
    await drawPage(env, file, 1, { fetchImpl: answering(() => refused(422, 'TOO_SLOW')) });
    const fetchImpl = answering(drawn);
    expect(await drawPage(env, file, 2, { fetchImpl })).toMatchObject({ pages: 3 });
    expect(await drawPage(env, file, 1, { fetchImpl, dpi: 150 })).toMatchObject({ pages: 3 });
    const other = { ...file, key: randomUUID() };
    expect(await drawPage(env, other, 1, { fetchImpl })).toMatchObject({ pages: 3 });
  });

  it('is tried again right away when it was not the fault of the file', async () => {
    const file = newFile();
    const fetchImpl = answering(() => new Response('Application Error', { status: 500 }), drawn);
    await expect(drawPage(env, file, 1, { fetchImpl })).rejects.toThrow(StorageError);
    expect(await drawPage(env, file, 1, { fetchImpl })).toMatchObject({ pages: 3 });

    const files = [null, opened()];
    const open = async () => files.shift()!;
    const missing = newFile({ open });
    expect(await drawPage(env, missing, 1, { fetchImpl })).toBeNull();
    expect(await drawPage(env, missing, 1, { fetchImpl })).toMatchObject({ pages: 3 });
  });
});

describe('a service that has trouble', () => {
  it('is asked again when it has too much to do', async () => {
    vi.useFakeTimers();
    const busy = () => refused(503, 'BUSY');
    const fetchImpl = answering(busy, busy, drawn);
    const drawing = drawPage(env, newFile(), 1, { fetchImpl });
    await vi.advanceTimersByTimeAsync(4999);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5001);
    expect(await drawing).toMatchObject({ pages: 3 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('is asked three times, and no more', async () => {
    vi.useFakeTimers();
    const fetchImpl = answering(() => refused(503, 'BUSY'));
    const drawing = drawPage(env, newFile(), 1, { fetchImpl });
    await Promise.all([
      expect(drawing).rejects.toThrow(new StorageError('The service that draws pages answered 503')),
      vi.advanceTimersByTimeAsync(20_000),
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['another error', () => refused(404, 'NOT_FOUND'), 'answered 404'],
    ['no JSON', () => new Response('Application Error', { status: 500 }), 'answered 500'],
    ['nothing', () => Promise.reject(new TypeError('fetch failed')), 'did not answer'],
  ])('is not taken for a file without pictures when it answers %s', async (_, answer, message) => {
    const drawing = drawPage(env, newFile(), 1, { fetchImpl: answering(answer) });
    await expect(drawing).rejects.toThrow(
      new StorageError(`The service that draws pages ${message}`),
    );
  });

  it.each([
    ['a page with a script', '<script>alert(1)</script>'],
    ['another kind of picture', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ['nothing', ''],
  ])('is not believed when its picture is none: %s', async (_, body) => {
    const headers = { 'content-type': 'image/jpeg' };
    const fetchImpl = answering(() => new Response(body, { headers }));
    await expect(drawPage(env, newFile(), 1, { fetchImpl })).rejects.toThrow(
      new StorageError('The service that draws pages did not answer with a picture'),
    );
  });

  it('is not listened to without end', async () => {
    const cancel = vi.fn();
    let megabytes = 0;
    const endless = new ReadableStream({
      start: controller => controller.enqueue(PICTURE),
      pull: controller => {
        megabytes += 1;
        controller.enqueue(new Uint8Array(2 ** 20));
      },
      cancel,
    });
    const fetchImpl = answering(() => new Response(endless));
    await expect(drawPage(env, newFile(), 1, { fetchImpl })).rejects.toThrow(
      new StorageError('The service that draws pages answered with too much'),
    );
    expect(cancel).toHaveBeenCalled();
    expect(megabytes).toBeLessThan(15);
  });

  it.each([
    ['to draw a page', {}],
    [
      'and the storage to read the file',
      {
        open: (signal: AbortSignal) =>
          new Promise<null>((_, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason as Error));
          }),
      },
    ],
  ])('is given a minute %s', async (_, file) => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    const drawing = drawPage(env, newFile(file), 1, { fetchImpl: neverAnswering() });
    setTimeout(() => limit.abort(), 20);
    await expect(drawing).rejects.toThrow();
    expect(timeout).toHaveBeenCalledWith(60_000);
  });
});

describe('many who look at once', () => {
  /** A file of each business, drawn until it is told to end. */
  function drawingsFor(owners: string[]) {
    const begun: number[] = [];
    const drawings = owners.map((ownerId, index) => {
      const answer = Promise.withResolvers<Response>();
      const reader = new AbortController();
      const open = async () => {
        begun.push(index);
        return opened();
      };
      const pages = drawPage(env, newFile({ ownerId, open }), 1, {
        fetchImpl: () => answer.promise,
        signal: reader.signal,
      }).then(
        page => page?.pages,
        () => 'left',
      );
      return { pages, leave: () => reader.abort(), end: () => answer.resolve(drawn()) };
    });
    return { begun, drawings, all: () => Promise.all(drawings.map(({ pages }) => pages)) };
  }

  it('wait for their turn, and those who leave are not served', async () => {
    const { begun, drawings, all } = drawingsFor(['a', 'b', 'c', 'd', 'e', 'f']);
    await vi.waitFor(() => expect(begun).toEqual([0, 1, 2, 3]));
    drawings[4]!.leave();
    for (const { end } of drawings) {
      end();
    }
    expect(await all()).toEqual([3, 3, 3, 3, 'left', 3]);
    expect(begun).toEqual([0, 1, 2, 3, 5]);
  });

  it('do not wait for a business that has many', async () => {
    const { begun, drawings, all } = drawingsFor(['a', 'a', 'a', 'a', 'b']);
    await vi.waitFor(() => expect(begun).toEqual([0, 1, 4]));
    drawings[0]!.end();
    await vi.waitFor(() => expect(begun).toEqual([0, 1, 4, 2]));
    for (const { end } of drawings) {
      end();
    }
    expect(await all()).toEqual([3, 3, 3, 3, 3]);
  });

  it('are not held up by somebody who left while theirs was drawn', async () => {
    const reader = new AbortController();
    const fetchImpl = neverAnswering();
    const drawing = drawPage(env, newFile(), 1, { fetchImpl, signal: reader.signal });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalled());
    reader.abort();
    await expect(drawing).rejects.toBeInstanceOf(StorageError);
  });
});
