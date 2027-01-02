import { afterEach, describe, expect, it, vi } from 'vitest';
import { openAtCloudinary } from '../cloudinary-files.js';
import { StorageError } from '../storage.js';

const ORIGINAL = 'https://res.cloudinary.com/demo/image/upload/v17/owner-1/abc.pdf';

const answering = (answer: () => Response | Promise<Response>) =>
  vi.fn<typeof fetch>(async () => answer());

const textOf = (body: ReadableStream<Uint8Array>) => new Response(body).text();

afterEach(() => {
  vi.useRealTimers();
});

describe('opening a file that is kept at Cloudinary', () => {
  it('hands on the file as it is', async () => {
    const fetchImpl = answering(
      () =>
        new Response('%PDF made up', {
          headers: { 'content-type': 'Application/PDF; charset=x', 'content-length': '12' },
        }),
    );
    const opened = await openAtCloudinary(ORIGINAL, null, { fetchImpl });
    expect(fetchImpl.mock.calls[0]![0]).toBe(ORIGINAL);
    expect(opened).toMatchObject({ contentType: 'application/pdf', size: 12 });
    expect(await textOf(opened!.body)).toBe('%PDF made up');
  });

  it('gives no size when the storage gave none, or the size of something packed', async () => {
    const sizeOf = async (headers: Record<string, string>) =>
      (
        await openAtCloudinary(ORIGINAL, null, {
          fetchImpl: answering(() => new Response('x', { headers })),
        })
      )?.size;
    expect(await sizeOf({})).toBeNull();
    expect(await sizeOf({ 'content-length': '900', 'content-encoding': 'gzip' })).toBeNull();
  });

  it.each([
    [1, 'https://res.cloudinary.com/demo/image/upload/v17/owner-1/abc.jpg'],
    [3, 'https://res.cloudinary.com/demo/image/upload/pg_3/v17/owner-1/abc.jpg'],
  ])('asks for a picture of page %i', async (page, address) => {
    const fetchImpl = answering(() => new Response('picture'));
    await openAtCloudinary(ORIGINAL, page, { fetchImpl });
    expect(fetchImpl.mock.calls[0]![0]).toBe(address);
  });

  it('asks for a page of a file that was recorded without its version', async () => {
    const fetchImpl = answering(() => new Response('picture'));
    await openAtCloudinary('https://res.cloudinary.com/demo/image/upload/abc.png', 2, {
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[0]![0]).toBe(
      'https://res.cloudinary.com/demo/image/upload/pg_2/abc.jpg',
    );
  });

  it.each([
    ['demo/image/upload/v17/a.b (1),c.pdf', 'demo/image/upload/v17/a.b%20(1),c.jpg'],
    ['demo/image/upload/v17/%D7%90.png', 'demo/image/upload/v17/%D7%90.jpg'],
    ['demo/video/upload/v17/scan.mov', 'demo/video/upload/v17/scan.jpg'],
    ['demo/image/upload/v17/a.PDF?x=1', 'demo/image/upload/v17/a.jpg'],
  ])('asks for a picture of a file with any name: %s', async (file, picture) => {
    const fetchImpl = answering(() => new Response('picture'));
    await openAtCloudinary(`https://res.cloudinary.com/${file}`, 1, { fetchImpl });
    expect(fetchImpl.mock.calls[0]![0]).toBe(`https://res.cloudinary.com/${picture}`);
  });

  it('has no picture of what Cloudinary cannot draw', async () => {
    const fetchImpl = answering(() => new Response('never asked'));
    const raw = 'https://res.cloudinary.com/demo/raw/upload/v17/owner-1/list.csv';
    expect(await openAtCloudinary(raw, 1, { fetchImpl })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    'https://files.example.com/demo/image/upload/v17/abc.pdf',
    'http://res.cloudinary.com/demo/image/upload/v17/abc.pdf',
    'https://res.cloudinary.com.example.com/demo/image/upload/v17/abc.pdf',
    'https://res.cloudinary.com:8443/demo/image/upload/v17/abc.pdf',
    'https://res.cloudinary.com@example.com/demo/image/upload/v17/abc.pdf',
    'file:///etc/hosts',
    '/demo/image/upload/v17/abc.pdf',
    '',
  ])('asks no other server: %s', async key => {
    const fetchImpl = answering(() => new Response('never asked'));
    expect(await openAtCloudinary(key, null, { fetchImpl })).toBeNull();
    expect(await openAtCloudinary(key, 1, { fetchImpl })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('follows the storage nowhere else', async () => {
    const fetchImpl = answering(() => new Response('x'));
    await openAtCloudinary(ORIGINAL, null, { fetchImpl });
    expect(fetchImpl.mock.calls[0]![1]).toMatchObject({ redirect: 'error' });
  });

  it.each([400, 404, 410])('finds nothing when the storage answers %i', async status => {
    const fetchImpl = answering(() => new Response('no such file', { status }));
    expect(await openAtCloudinary(ORIGINAL, 9, { fetchImpl })).toBeNull();
  });

  it.each([401, 403, 420, 429, 500, 503])(
    'does not take it for a missing file when the storage answers %i',
    async status => {
      const fetchImpl = answering(() => new Response('later', { status }));
      await expect(openAtCloudinary(ORIGINAL, null, { fetchImpl })).rejects.toThrow(
        new StorageError(`The file storage answered ${status}`),
      );
    },
  );

  it('says so when the storage cannot be reached', async () => {
    const cause = new TypeError('fetch failed');
    const fetchImpl = answering(() => Promise.reject(cause));
    await expect(openAtCloudinary(ORIGINAL, null, { fetchImpl })).rejects.toMatchObject({
      name: 'StorageError',
      cause,
    });
  });

  describe('with a storage that takes its time', () => {
    /** Answers when told to, and gives up when it is told to, as `fetch` does. */
    function slowStorage() {
      let answer!: (response: Response) => void;
      let signal!: AbortSignal;
      const fetchImpl = vi.fn<typeof fetch>((_, init) => {
        signal = init!.signal!;
        return new Promise((resolve, reject) => {
          answer = resolve;
          signal.addEventListener('abort', () => reject(signal.reason as Error));
        });
      });
      return { fetchImpl, answer: (response: Response) => answer(response), signal: () => signal };
    }

    it('gives up when there is no answer within half a minute', async () => {
      vi.useFakeTimers();
      const { fetchImpl } = slowStorage();
      const opening = openAtCloudinary(ORIGINAL, null, { fetchImpl });
      await Promise.all([
        expect(opening).rejects.toBeInstanceOf(StorageError),
        vi.advanceTimersByTimeAsync(30_000),
      ]);
    });

    it('lets a large file take longer than that, once it has begun', async () => {
      vi.useFakeTimers();
      const { fetchImpl, answer, signal } = slowStorage();
      const opening = openAtCloudinary(ORIGINAL, null, { fetchImpl });
      answer(new Response('the first part'));
      await opening;
      await vi.advanceTimersByTimeAsync(599_000);
      expect(signal().aborted).toBe(false);
      // But not for ever, when the reader stopped reading.
      await vi.advanceTimersByTimeAsync(1000);
      expect(signal().aborted).toBe(true);
    });

    it('does not begin for somebody who has left', async () => {
      const { fetchImpl, signal } = slowStorage();
      const opening = openAtCloudinary(ORIGINAL, null, {
        fetchImpl: (...args) => {
          const answer = fetchImpl(...args);
          return signal().aborted ? Promise.reject(signal().reason as Error) : answer;
        },
        signal: AbortSignal.abort(),
      });
      await expect(opening).rejects.toBeInstanceOf(StorageError);
    });

    it('ends the download when nobody waits for it any more', async () => {
      const { fetchImpl, answer, signal } = slowStorage();
      const reader = new AbortController();
      const opening = openAtCloudinary(ORIGINAL, null, { fetchImpl, signal: reader.signal });
      answer(new Response('the first part'));
      await opening;
      reader.abort();
      expect(signal().aborted).toBe(true);
    });
  });
});
