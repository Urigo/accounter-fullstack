import { describe, expect, it } from 'vitest';
import { workersByMonth } from '../payroll-calculation.helper.js';

describe('workersByMonth', () => {
  /** Two workers employed since January, and a third who started in March. */
  const payroll = [
    { startDate: '2024-05-01' },
    { startDate: '2026-01-15' },
    { startDate: '2026-03-01' },
  ];

  it('is empty when nothing is listed', () => {
    expect(workersByMonth([], payroll)).toEqual([]);
  });

  it('groups by month, oldest first, and keeps the order of the workers', () => {
    expect(
      workersByMonth(
        [
          { workerId: 'a', month: '2026-04' },
          { workerId: 'a', month: '2026-02' },
          { workerId: 'c', month: '2026-04' },
        ],
        payroll,
      ),
    ).toEqual([
      { month: '2026-02', workerIds: ['a'], allWorkers: false },
      { month: '2026-04', workerIds: ['a', 'c'], allWorkers: false },
    ]);
  });

  it('knows when a month is listed for everyone who was employed in it', () => {
    const listed = (month: '2026-02' | '2026-03', ...workerIds: string[]) =>
      workerIds.map(workerId => ({ workerId, month }));

    // the worker who started in March did not work in February
    expect(
      workersByMonth([...listed('2026-02', 'a', 'b'), ...listed('2026-03', 'a', 'b')], payroll).map(
        ({ month, allWorkers }) => [month, allWorkers],
      ),
    ).toEqual([
      ['2026-02', true],
      ['2026-03', false],
    ]);
    expect(workersByMonth(listed('2026-03', 'a', 'b', 'c'), payroll)).toEqual([
      { month: '2026-03', workerIds: ['a', 'b', 'c'], allWorkers: true },
    ]);
  });
});
