import { describe, expect, it } from 'vitest';
import { chartConfig, toMonthRows } from '../chart.js';

const month = (date: string, income: number, expense: number, balance: number) => ({
  date,
  income: { raw: income },
  expense: { raw: expense },
  balance: { raw: balance },
});

describe('toMonthRows', () => {
  it('labels each month by year and month, and draws expense below zero', () => {
    expect(toMonthRows([month('2026-01-01', 1000, 400, 600)])).toEqual([
      {
        month: '2026-01',
        income: 1000,
        expense: -400,
        monthBalance: 600,
        cumulativeBalance: 600,
      },
    ]);
  });

  it("takes the month's balance from its own income and expense, and the cumulative one as sent", () => {
    const rows = toMonthRows([
      month('2026-01-01', 1000, 400, 600),
      month('2026-02-01', 200, 900, -100),
    ]);
    expect(rows.map(row => row.monthBalance)).toEqual([600, -700]);
    expect(rows.map(row => row.cumulativeBalance)).toEqual([600, -100]);
  });

  it('keeps the months in the order they were sent', () => {
    const rows = toMonthRows([month('2026-03-01', 0, 0, 0), month('2026-01-01', 0, 0, 0)]);
    expect(rows.map(row => row.month)).toEqual(['2026-03', '2026-01']);
  });

  it('gives every series a label and a colour', () => {
    for (const key of ['income', 'expense', 'monthBalance', 'cumulativeBalance'] as const) {
      expect(chartConfig[key].label).toBeTruthy();
      expect(chartConfig[key].color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
