import { describe, expect, it } from 'vitest';
import { monthlyLeaveAccrual } from '@accounter/israeli-payroll';
import {
  rowJobShare,
  seniorityYear,
  startMonthShare,
  statutoryVacationAccrual,
  walkLeaveBalance,
  type LeaveSalaryRow,
} from '../leave-balance.helper.js';

/* All figures are made up. */

function row(month: string, fields: Partial<LeaveSalaryRow> = {}): LeaveSalaryRow {
  return {
    month,
    job_percentage: '100',
    hours: null,
    vacation_takeout: null,
    vacation_days_taken: '0',
    vacation_days_accrued: null,
    vacation_days_redeemed: null,
    vacation_days_balance: null,
    sickness_days_taken: '0',
    sickness_days_accrued: null,
    sickness_days_balance: null,
    ...fields,
  };
}

function months(from: string, count: number, fields: Partial<LeaveSalaryRow> = {}) {
  const [year, month] = from.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const index = year * 12 + (month - 1) + i;
    const m = `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
    return row(m, fields);
  });
}

describe('rowJobShare', () => {
  it.each([
    [{ job_percentage: '100', hours: null }, 1],
    [{ job_percentage: '50', hours: '182' }, 0.5],
    // hourly: job percentage 0, hours over a full-time month
    [{ job_percentage: '0', hours: '91' }, 0.5],
    [{ job_percentage: '0', hours: '400' }, 1],
    [{ job_percentage: '0', hours: null }, 0],
  ])('%o -> %d', (fields, share) => {
    expect(rowJobShare(fields)).toBe(share);
  });
});

describe('statutory accrual', () => {
  it('counts seniority years from the start month', () => {
    expect(seniorityYear('2020-03-15', '2020-03')).toBe(1);
    expect(seniorityYear('2020-03-15', '2021-02')).toBe(1);
    expect(seniorityYear('2020-03-15', '2021-03')).toBe(2);
  });

  it('follows the Annual Leave Law, not a private table', () => {
    const accrual = (year: number, workDaysPerWeek = 5) =>
      statutoryVacationAccrual({
        startDate: '2010-01-01',
        month: `${2010 + year - 1}-06`,
        workDaysPerWeek,
        jobShare: 1,
      });
    // 5-day week: 12 days a year for years 1-5, then 14, ..., and at most 20
    expect(accrual(5) * 12).toBeCloseTo(12, 2);
    expect(accrual(6) * 12).toBeCloseTo(14, 2);
    expect(accrual(9) * 12).toBeCloseTo(17, 2);
    expect(accrual(14) * 12).toBeCloseTo(20, 2);
    // a 6-day week earns more working days
    expect(accrual(9, 6) * 12).toBeCloseTo(monthlyLeaveAccrual({ seniorityYear: 9, workDaysPerWeek: 6, year: 2018 }) * 12, 2);
    expect(accrual(9, 6)).toBeGreaterThan(accrual(9));
  });
});

describe('start month', () => {
  it('is the employed part of the start month, and 1 for any other month', () => {
    expect(startMonthShare('2021-03-15', '2021-03')).toBeCloseTo(17 / 31, 6);
    expect(startMonthShare('2021-03-01', '2021-03')).toBe(1);
    expect(startMonthShare('2024-02-29', '2024-02')).toBeCloseTo(1 / 29, 6);
    expect(startMonthShare('2021-03-15', '2021-04')).toBe(1);
  });

  it('accrues the employed part of the start month for a monthly employee, to the half day', () => {
    const accrual = (startDate: string, month: string, hourly = false) =>
      statutoryVacationAccrual({ startDate, month, workDaysPerWeek: 5, jobShare: 1, hourly });
    // 12 days a year: one day a month
    expect(accrual('2021-03-15', '2021-03')).toBe(0.5);
    expect(accrual('2021-03-05', '2021-03')).toBe(1);
    expect(accrual('2021-03-28', '2021-03')).toBe(0);
    expect(accrual('2021-03-01', '2021-03')).toBeCloseTo(1, 4);
    expect(accrual('2021-03-15', '2021-04')).toBeCloseTo(1, 4);
    // an hourly month already counts only the hours worked
    expect(accrual('2021-03-15', '2021-03', true)).toBeCloseTo(1, 4);
  });

  it('walks a mid-month hire from half a day', () => {
    const walk = walkLeaveBalance('VACATION', {
      throughMonth: '2021-12',
      startDate: '2021-03-15',
      rows: months('2021-03', 10),
    });
    expect(walk.problems).toEqual([]);
    expect(walk.balance).toBeCloseTo(9.5, 4);
  });

  it('does not prorate an hourly start month', () => {
    const walk = walkLeaveBalance('VACATION', {
      throughMonth: '2021-03',
      startDate: '2021-03-15',
      rows: [row('2021-03', { job_percentage: '0', hours: '91' })],
    });
    expect(walk.balance).toBeCloseTo(0.5, 4);
  });
});

describe('walkLeaveBalance (vacation)', () => {
  it('walks imported history from the start of work: accrual less days taken', () => {
    const rows = months('2024-01', 12);
    rows[5].vacation_days_taken = '3';
    const result = walkLeaveBalance('VACATION', {
      startDate: '2024-01-01',
      throughMonth: '2024-12',
      rows,
    });
    expect(result.problems).toEqual([]);
    expect(result.anchor).toEqual({ kind: 'START', month: '2024-01', days: 0 });
    expect(result.accrued).toBeCloseTo(12, 2);
    expect(result.taken).toBe(3);
    expect(result.balance).toBeCloseTo(9, 2);
  });

  it('accepts history that starts the month after a hire', () => {
    const result = walkLeaveBalance('VACATION', {
      startDate: '2024-01-25',
      throughMonth: '2024-12',
      rows: months('2024-02', 11),
    });
    expect(result.problems).toEqual([]);
    expect(result.balance).toBeCloseTo(11, 2);
  });

  it('refuses to guess when the records start after the start of work, and uses an opening balance when given', () => {
    const rows = months('2023-01', 24);
    const unknown = walkLeaveBalance('VACATION', {
      startDate: '2020-05-01',
      throughMonth: '2024-12',
      rows,
    });
    expect(unknown.balance).toBeNull();
    expect(unknown.problems).toEqual([
      { kind: 'UNKNOWN_OPENING', startMonth: '2020-05', firstRecordMonth: '2023-01' },
    ]);

    const known = walkLeaveBalance('VACATION', {
      startDate: '2020-05-01',
      throughMonth: '2024-12',
      rows,
      openings: [{ as_of_month: '2023-12', vacation_days: '20', sickness_days: null }],
    });
    expect(known.problems).toEqual([]);
    expect(known.anchor).toEqual({ kind: 'OPENING', month: '2023-12', days: 20 });
    expect(known.monthsWalked).toBe(12);
    expect(known.balance).toBeCloseTo(32, 2);
  });

  it('reports months whose days taken are unknown, unless an opening balance after them covers them', () => {
    const rows = months('2024-01', 12);
    rows[0].vacation_days_taken = null;
    rows[1].vacation_days_taken = null;
    const result = walkLeaveBalance('VACATION', {
      startDate: '2024-01-01',
      throughMonth: '2024-12',
      rows,
    });
    expect(result.balance).toBeNull();
    expect(result.problems).toEqual([{ kind: 'UNKNOWN_TAKEN', months: ['2024-01', '2024-02'] }]);

    const covered = walkLeaveBalance('VACATION', {
      startDate: '2024-01-01',
      throughMonth: '2024-12',
      rows,
      openings: [{ as_of_month: '2024-02', vacation_days: '2', sickness_days: null }],
    });
    expect(covered.problems).toEqual([]);
    expect(covered.balance).toBeCloseTo(12, 2);
  });

  it('carries imported months into payroll-engine months, and engine months into imported ones', () => {
    // imported 2024, engine from 2025-01 (it writes accrual, days taken and the balance)
    const rows = [
      ...months('2024-01', 12),
      row('2025-01', {
        vacation_days_accrued: '1',
        vacation_days_taken: '2',
        vacation_days_balance: '11',
      }),
      row('2025-02', { vacation_days_accrued: '1', vacation_days_taken: '0', vacation_days_balance: '12' }),
    ];
    const result = walkLeaveBalance('VACATION', {
      startDate: '2024-01-01',
      throughMonth: '2025-03',
      rows: [...rows, row('2025-03', { vacation_days_taken: '1' })],
    });
    expect(result.warnings).toEqual([]);
    expect(result.anchor).toEqual({ kind: 'RECORD', month: '2025-02', days: 12 });
    expect(result.balance).toBeCloseTo(12, 2);
  });

  it('warns when a recorded balance differs from the walk, and trusts the record', () => {
    const rows = [
      ...months('2024-01', 12),
      // an engine month that started from a balance of 0
      row('2025-01', { vacation_days_accrued: '1', vacation_days_taken: '0', vacation_days_balance: '1' }),
    ];
    const result = walkLeaveBalance('VACATION', {
      startDate: '2024-01-01',
      throughMonth: '2025-01',
      rows,
    });
    expect(result.balance).toBe(1);
    expect(result.warnings).toEqual([
      { kind: 'BALANCE_MISMATCH', month: '2025-01', recorded: 1, computed: 13 },
    ]);
  });

  it('subtracts redeemed days, and warns on a payout without days', () => {
    const rows = months('2024-01', 12);
    rows[6].vacation_days_redeemed = '4';
    rows[6].vacation_takeout = '2000';
    rows[9].vacation_takeout = '500';
    const result = walkLeaveBalance('VACATION', {
      startDate: '2024-01-01',
      throughMonth: '2024-12',
      rows,
    });
    expect(result.redeemed).toBe(4);
    expect(result.balance).toBeCloseTo(8, 2);
    expect(result.warnings).toEqual([{ kind: 'REDEMPTION_WITHOUT_DAYS', months: ['2024-10'] }]);
  });

  it('accrues nothing in a month with no record, and lists it', () => {
    const rows = months('2024-01', 12).filter(r => r.month !== '2024-07');
    const result = walkLeaveBalance('VACATION', {
      startDate: '2024-01-01',
      throughMonth: '2024-12',
      rows,
    });
    expect(result.balance).toBeCloseTo(11, 2);
    expect(result.warnings).toEqual([{ kind: 'GAP_MONTHS', months: ['2024-07'] }]);
  });

  it('scales accrual by job share once: part-time, a changing percentage, and hourly', () => {
    const partTime = walkLeaveBalance('VACATION', {
      startDate: '2024-01-01',
      throughMonth: '2024-12',
      rows: [...months('2024-01', 6, { job_percentage: '50' }), ...months('2024-07', 6)],
    });
    expect(partTime.balance).toBeCloseTo(9, 2);

    const hourly = walkLeaveBalance('VACATION', {
      startDate: '2024-01-01',
      throughMonth: '2024-12',
      rows: months('2024-01', 12, { job_percentage: '0', hours: '91' }),
    });
    expect(hourly.balance).toBeCloseTo(6, 2);
  });

  it('uses the seniority rate of each month, past 5 and 9 years, and the 6-day week', () => {
    // from 2017, after the 2016 amendment (before it, years 1-4 earned fewer days)
    const rows = months('2017-01', 12 * 10);
    const fiveDay = walkLeaveBalance('VACATION', {
      startDate: '2017-01-01',
      throughMonth: '2026-12',
      rows,
    });
    // 12 × 5 + 14 + 15 + 16 + 17 + 18 working days
    expect(fiveDay.balance).toBeCloseTo(60 + 14 + 15 + 16 + 17 + 18, 1);

    const sixDay = walkLeaveBalance('VACATION', {
      startDate: '2017-01-01',
      throughMonth: '2026-12',
      rows,
      workDaysPerWeekOf: () => 6,
    });
    expect(sixDay.balance!).toBeGreaterThan(fiveDay.balance!);
  });

  it('is 0 for a hire of the month with no record yet', () => {
    expect(
      walkLeaveBalance('VACATION', { startDate: '2025-03-10', throughMonth: '2025-03', rows: [] })
        .balance,
    ).toBe(0);
  });

  it('lets an opening balance of the same month win over a recorded one', () => {
    const result = walkLeaveBalance('VACATION', {
      startDate: '2024-01-01',
      throughMonth: '2024-06',
      rows: [...months('2024-01', 5), row('2024-06', { vacation_days_balance: '9' })],
      openings: [{ as_of_month: '2024-06', vacation_days: '4', sickness_days: null }],
    });
    expect(result.anchor).toEqual({ kind: 'OPENING', month: '2024-06', days: 4 });
    expect(result.balance).toBe(4);
  });
});

describe('walkLeaveBalance (sick)', () => {
  it('accrues 1.5 days a month by job share, less days taken, capped at 90', () => {
    const rows = months('2024-01', 12);
    rows[2].sickness_days_taken = '2';
    const result = walkLeaveBalance('SICK', {
      startDate: '2024-01-01',
      throughMonth: '2024-12',
      rows,
    });
    expect(result.balance).toBe(16);

    const capped = walkLeaveBalance('SICK', {
      startDate: '2010-01-01',
      throughMonth: '2024-12',
      rows: months('2010-01', 15 * 12),
    });
    expect(capped.balance).toBe(90);
  });
});
