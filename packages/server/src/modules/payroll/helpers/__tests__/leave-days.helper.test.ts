import { describe, expect, it } from 'vitest';
import { leaveDatesInRange, leaveTotals, assertPortion } from '../leave-days.helper.js';

describe('leaveDatesInRange', () => {
  it('logs a single date as given, even on a weekend', () => {
    expect(leaveDatesInRange('2026-12-18', null)).toEqual(['2026-12-18']);
    expect(leaveDatesInRange('2026-12-18', '2026-12-18')).toEqual(['2026-12-18']);
  });

  it('skips Friday and Saturday in a range for a 5-day week', () => {
    // Thu 17 .. Mon 21 December 2026
    expect(leaveDatesInRange('2026-12-17', '2026-12-21')).toEqual([
      '2026-12-17',
      '2026-12-20',
      '2026-12-21',
    ]);
  });

  it('skips only Saturday for a 6-day week', () => {
    expect(leaveDatesInRange('2026-12-17', '2026-12-21', 6)).toEqual([
      '2026-12-17',
      '2026-12-18',
      '2026-12-20',
      '2026-12-21',
    ]);
  });

  it('runs across months', () => {
    expect(leaveDatesInRange('2026-12-31', '2027-01-03')).toEqual(['2026-12-31', '2027-01-03']);
  });

  it('refuses bad ranges', () => {
    expect(() => leaveDatesInRange('2026-12-21', '2026-12-20')).toThrow(/before/);
    expect(() => leaveDatesInRange('2026-02-30', null)).toThrow(/not a date/);
    expect(() => leaveDatesInRange('2026-12-18', '2026-12-19')).toThrow(/no working days/);
    expect(() => leaveDatesInRange('2026-01-01', '2026-03-31')).toThrow(/at most/);
  });
});

describe('leaveTotals', () => {
  it('adds up a month by kind, half days included', () => {
    const days = [
      { date: '2026-12-01', kind: 'SICK', portion: 1 },
      { date: '2026-12-02', kind: 'SICK', portion: 0.5 },
      { date: '2026-12-03', kind: 'VACATION', portion: 1 },
      { date: '2026-12-04', kind: 'RESERVE', portion: 1 },
      { date: '2027-01-03', kind: 'VACATION', portion: 1 },
    ];
    expect(leaveTotals(days, '2026-12')).toEqual({ vacationDays: 1, sickDays: 1.5, reserveDays: 1 });
    expect(leaveTotals(days, '2027-01')).toEqual({ vacationDays: 1, sickDays: 0, reserveDays: 0 });
  });
});

describe('assertPortion', () => {
  it('accepts a whole or a half day only', () => {
    expect(() => assertPortion(1)).not.toThrow();
    expect(() => assertPortion(0.5)).not.toThrow();
    expect(() => assertPortion(0.25)).toThrow();
  });
});
