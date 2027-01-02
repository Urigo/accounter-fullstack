import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { moveFiles, type FilesMove } from '../../files/move-files.js';
import type { DBProvider } from '../../modules/app-providers/db.provider.js';
import { setLogWriter } from '../../observability/log.js';
import type { Environment } from '../../shared/types/index.js';
import { startMovingFiles } from '../move-files.js';

vi.mock('../../files/move-files.js', () => ({ moveFiles: vi.fn() }));

const HOUR = 60 * 60 * 1000;
const DONE: FilesMove = {
  businesses: 1,
  moved: 7,
  withoutPicture: 0,
  missing: 2,
  failed: 0,
  finished: true,
  left: 2,
  notCompared: 0,
  different: 0,
  atCloudinary: 9,
  notListed: 2,
  withoutFile: 0,
};
const env = {} as Environment;
const db = {} as DBProvider;

let lines: Record<string, unknown>[];
const start = () => startMovingFiles(env, ['a business'], db);

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(moveFiles).mockReset();
  lines = [];
  setLogWriter(line => void lines.push(JSON.parse(line)));
});

afterEach(() => {
  vi.useRealTimers();
  setLogWriter();
});

describe('moving files in the background', () => {
  it('starts at once, says how it went, and is done when nothing is left to try', async () => {
    vi.mocked(moveFiles).mockResolvedValue(DONE);
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.mocked(moveFiles).mock.calls[0]!.slice(0, 2)).toEqual([env, db]);
    expect(vi.mocked(moveFiles).mock.calls[0]![3]).toEqual(['a business']);
    expect(lines).toEqual([
      expect.objectContaining({ level: 'info', module: 'jobs', msg: 'files-moved', ...DONE }),
    ]);

    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(moveFiles).toHaveBeenCalledOnce();
  });

  it.each([
    ['another server was at it', null, []],
    ['some did not work', { ...DONE, failed: 1 }, ['info']],
    ['some have come since', { ...DONE, left: 3 }, ['info']],
    ['it had to stop', { ...DONE, finished: false }, ['error']],
  ])('tries again after an hour when %s', async (_, outcome, levels) => {
    vi.mocked(moveFiles).mockResolvedValueOnce(outcome).mockResolvedValue(DONE);
    start();
    await vi.advanceTimersByTimeAsync(HOUR - 1);
    expect(moveFiles).toHaveBeenCalledOnce();
    expect(lines.map(({ level }) => level)).toEqual(levels);
    await vi.advanceTimersByTimeAsync(1);
    expect(moveFiles).toHaveBeenCalledTimes(2);
    // Each run hears from the one before what did not work.
    const [first, second] = vi.mocked(moveFiles).mock.calls.map(([, , , , options]) => options);
    expect(first!.failedBefore).toBeInstanceOf(Set);
    expect(second!.failedBefore).toBe(first!.failedBefore);
  });

  it('tries again when the run failed as a whole, and says why', async () => {
    vi.mocked(moveFiles)
      .mockRejectedValueOnce(new Error('Cloudinary did not list its files'))
      .mockResolvedValue(DONE);
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(lines).toEqual([
      expect.objectContaining({
        level: 'error',
        msg: 'files-move-failed',
        error: expect.objectContaining({ message: 'Cloudinary did not list its files' }),
      }),
    ]);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(moveFiles).toHaveBeenCalledTimes(2);
  });

  it.each(['ends', 'fails'])('stops with the server without a word, also when the run %s', async how => {
    vi.mocked(moveFiles).mockImplementation(
      async (_env, _db, _cloudinary, _businesses, { signal } = {}) => {
        await new Promise(resolve => signal!.addEventListener('abort', resolve));
        if (how === 'fails') {
          throw new Error('The connection has ended');
        }
        return { ...DONE, finished: false };
      },
    );
    start().cancel();
    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(moveFiles).toHaveBeenCalledOnce();
    expect(vi.mocked(moveFiles).mock.calls[0]![4]!.signal!.aborted).toBe(true);
    expect(lines).toEqual([]);
  });
});
