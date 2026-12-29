import { describe, expect, it } from 'vitest';
import { balancePeriods } from '../balance-periods.js';

// Invented amounts
const movement = (invoiceDate: string, raw: number) => ({ invoiceDate, amount: { raw } });
const today = '2031-04-10';

describe('balancePeriods', () => {
  it('sums credit and debit apart and carries the opening balance', () => {
    const { length, periods } = balancePeriods({
      movements: [
        movement('2031-01-05', 100),
        movement('2031-01-20', -40),
        movement('2031-03-02', -60),
      ],
      openingBalance: 10,
      fromDate: '2031-01-01',
      toDate: '2031-12-31',
      today: '2031-03-10',
    });

    expect(length).toBe('MONTHLY');
    expect(periods).toEqual([
      { key: '2031-01', credit: 100, debit: -40, balance: 70 },
      { key: '2031-02', credit: 0, debit: 0, balance: 70 },
      { key: '2031-03', credit: 0, debit: -60, balance: 10 },
    ]);
  });

  it('stops the current year at today, but not before a later movement', () => {
    const keys = (date: string) =>
      balancePeriods({
        movements: [movement(date, 1)],
        openingBalance: 0,
        fromDate: '2031-01-01',
        toDate: '2031-12-31',
        today,
      }).periods.map(({ key }) => key);

    expect(keys('2031-02-01').at(-1)).toBe('2031-04');
    expect(keys('2031-06-01').at(-1)).toBe('2031-06');
  });

  it('shows a whole past year, with only an opening balance to carry', () => {
    const { periods } = balancePeriods({
      movements: [],
      openingBalance: -50,
      fromDate: '2030-01-01',
      toDate: '2030-12-31',
      today,
    });

    expect(periods).toHaveLength(12);
    expect(periods.every(({ balance }) => balance === -50)).toBe(true);
  });

  it('runs from the first movement to the last with no dates, in any order', () => {
    const { periods } = balancePeriods({
      movements: [movement('2030-02-28', 5), movement('2029-12-31', 5)],
      openingBalance: 0,
      today,
    });

    expect(periods.map(({ key }) => key)).toEqual(['2029-12', '2030-01', '2030-02']);
  });

  it('draws more than 24 months by quarter', () => {
    const run = (last: string) =>
      balancePeriods({
        movements: [movement('2029-01-15', 30), movement('2029-03-15', -10), movement(last, 1)],
        openingBalance: 0,
        today,
      });

    expect(run('2030-12-01').length).toBe('MONTHLY');
    const long = run('2031-01-01');
    expect(long.length).toBe('QUARTERLY');
    expect(long.periods).toHaveLength(9);
    expect(long.periods[0]).toEqual({ key: '2029-Q1', credit: 30, debit: -10, balance: 20 });
    expect(long.periods.at(-1)!.key).toBe('2031-Q1');
  });

  it('gives no balance when the opening balance is not known', () => {
    const { periods } = balancePeriods({
      movements: [movement('2031-01-05', 100)],
      openingBalance: null,
      today,
    });

    expect(periods).toEqual([{ key: '2031-01', credit: 100, debit: 0, balance: null }]);
  });

  it('ends a settled account at exactly zero', () => {
    const { periods } = balancePeriods({
      movements: [
        movement('2031-01-01', 0.1),
        movement('2031-01-01', 0.2),
        movement('2031-01-02', -0.3),
      ],
      openingBalance: 0,
      today,
    });

    expect(periods[0].balance).toBe(0);
  });

  it('has no periods without movements or dates', () => {
    expect(balancePeriods({ movements: [], openingBalance: 0, today }).periods).toEqual([]);
  });
});
