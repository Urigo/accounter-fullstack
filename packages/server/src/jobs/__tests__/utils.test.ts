import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scheduleDailyAtUtc, scheduleEvery } from '../utils.js';

const HOUR = 60 * 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-01-01T01:30:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('scheduleEvery', () => {
  it('runs the task after each interval, until it is cancelled', async () => {
    const task = vi.fn(async () => {});
    const schedule = scheduleEvery(HOUR, task);
    expect(task).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(task).toHaveBeenCalledTimes(3);

    schedule.cancel();
    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(task).toHaveBeenCalledTimes(3);
  });

  it('starts no run while the last one goes on', async () => {
    let finish = (): void => {};
    const task = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        }),
    );
    const schedule = scheduleEvery(HOUR, task);

    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(task).toHaveBeenCalledOnce();

    finish();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(task).toHaveBeenCalledTimes(2);
    schedule.cancel();
  });

  it('goes on after a run that failed', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const task = vi.fn(async () => {
      throw new Error('The database is down');
    });
    const schedule = scheduleEvery(HOUR, task);

    await vi.advanceTimersByTimeAsync(2 * HOUR);
    expect(task).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledTimes(2);
    schedule.cancel();
  });
});

describe('scheduleDailyAtUtc', () => {
  it('runs the task at that time of every day, until it is cancelled', async () => {
    const task = vi.fn(async () => {});
    const schedule = scheduleDailyAtUtc(2, 0, 24 * HOUR, task);

    await vi.advanceTimersByTimeAsync(HOUR / 2 - 1);
    expect(task).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(task).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(24 * HOUR);
    expect(task).toHaveBeenCalledTimes(2);

    schedule.cancel();
    await vi.advanceTimersByTimeAsync(48 * HOUR);
    expect(task).toHaveBeenCalledTimes(2);
  });
});
