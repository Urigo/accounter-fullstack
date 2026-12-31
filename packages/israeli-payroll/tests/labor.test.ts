import { describe, expect, it } from 'vitest';
import {
  accrueSickDays,
  annualLeaveDays,
  calculatePayslip,
  checkMinimumWage,
  convalescenceDays,
  convalescencePay,
  minimumWage,
  monthlyLeaveAccrual,
  severancePay,
  sickPay,
} from '../src/index.js';
import { man, pension, warningCodes } from './helpers.js';

describe('minimum wage', () => {
  it('adult monthly and hourly by April-to-March period', () => {
    expect(minimumWage('2026-03')).toMatchObject({ monthly: 6247.67, hourly: 34.32, share: 1 });
    expect(minimumWage('2026-04')).toMatchObject({ monthly: 6443.85, hourly: 35.4, share: 1 });
  });

  it('youth: 70% under 16, 75% under 17, 83% under 18', () => {
    expect(minimumWage('2026-05', '2011-01-01')).toMatchObject({ share: 0.7, monthly: 4510.7 });
    expect(minimumWage('2026-05', '2010-01-01')).toMatchObject({
      share: 0.75,
      monthly: 4832.89,
      hourly: 27.94,
    });
    expect(minimumWage('2026-05', '2009-01-01').share).toBe(0.83);
    expect(minimumWage('2026-05', '2008-01-01').share).toBe(1);
  });

  it('monthly pay against the minimum × job percentage × part of the month', () => {
    expect(checkMinimumWage({ month: '2026-05', payBasis: 'monthly', amount: 6000 })).toEqual({
      ok: false,
      required: 6443.85,
      actual: 6000,
      shortfall: 443.85,
    });
    expect(
      checkMinimumWage({ month: '2026-05', payBasis: 'monthly', amount: 3300, jobPercentage: 50 })
        .ok,
    ).toBe(true);
    expect(
      checkMinimumWage({ month: '2026-05', payBasis: 'monthly', amount: 3300, monthShare: 0.5 }).ok,
    ).toBe(true);
    expect(checkMinimumWage({ month: '2026-05', payBasis: 'hourly', amount: 35 }).ok).toBe(false);
    expect(checkMinimumWage({ month: '2026-05', payBasis: 'hourly', amount: 35.4 }).ok).toBe(true);
  });

  it('payslip warning for pay below the minimum, not for a part-time job paid in proportion', () => {
    const slip = (amount: number, jobPercentage?: number) =>
      calculatePayslip({
        employee: { ...man, ...(jobPercentage ? { jobPercentage } : {}) },
        month: '2026-05',
        payItems: [{ code: 'BASE_SALARY', amount }],
        creditPoints: 2.25,
        funds: { pension },
      });
    expect(warningCodes(slip(6000))).toEqual(['BELOW_MINIMUM_WAGE']);
    expect(warningCodes(slip(3300, 50))).toEqual([]);
    // allowances that are not part of the minimum-wage pay do not count
    const withTravel = calculatePayslip({
      employee: man,
      month: '2026-05',
      payItems: [
        { code: 'BASE_SALARY', amount: 6000 },
        { code: 'TRAVEL', amount: 600 },
      ],
      creditPoints: 2.25,
      funds: { pension },
    });
    expect(warningCodes(withTravel)).toEqual(['BELOW_MINIMUM_WAGE']);
  });
});

describe('convalescence pay', () => {
  it('days by seniority: 5, 6, 6, 7 … 7, 8 … 8, 9 … 9, 10', () => {
    expect([0, 1, 2, 3, 4, 10, 11, 15, 16, 19, 20, 30].map(convalescenceDays)).toEqual([
      0, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10,
    ]);
  });

  it('days × daily rate × job percentage', () => {
    expect(convalescencePay({ month: '2026-07', seniorityYear: 4 })).toEqual({
      days: 7,
      dailyRate: 451.5,
      gross: 3160.5,
      reduction: 0,
      net: 3160.5,
    });
    expect(convalescencePay({ month: '2023-06', seniorityYear: 2, jobPercentage: 50 }).gross).toBe(
      1134,
    );
    expect(
      convalescencePay({ month: '2026-07', seniorityYear: 4, dailyRateOverride: 500 }).gross,
    ).toBe(3500);
  });

  it('2024 and 2025: one day (half a day for low earners) goes to the Tax Authority', () => {
    expect(convalescencePay({ month: '2025-07', seniorityYear: 4 })).toMatchObject({
      gross: 2926,
      reduction: 418,
      net: 2508,
    });
    expect(
      convalescencePay({ month: '2025-07', seniorityYear: 4, averageRecentWage: 6000 }).reduction,
    ).toBe(209);
    expect(
      convalescencePay({ month: '2024-07', seniorityYear: 4, averageRecentWage: 6100 }).reduction,
    ).toBe(418);
    expect(
      convalescencePay({ month: '2025-07', seniorityYear: 4, jobPercentage: 50, yearShare: 0.5 })
        .reduction,
    ).toBe(104.5);
    expect(convalescencePay({ month: '2026-07', seniorityYear: 4 }).reduction).toBe(0);
  });
});

describe('sick leave', () => {
  it('1.5 days a month up to 90', () => {
    expect(accrueSickDays({ balance: 0, monthsWorked: 12 })).toBe(18);
    expect(accrueSickDays({ balance: 85, monthsWorked: 6 })).toBe(90);
    expect(accrueSickDays({ balance: 85, monthsWorked: 6, used: 5 })).toBe(85);
    expect(accrueSickDays({ balance: 0, monthsWorked: 0.5 })).toBe(0.75);
  });

  it('day 1 unpaid, days 2-3 at half, from day 4 full', () => {
    expect(sickPay({ days: 5, dailyWage: 500 })).toEqual({
      paidDays: 4,
      amount: 1500,
      daysCharged: 5,
      percentByDay: [0, 0.5, 0.5, 1, 1],
    });
  });

  it('days beyond the balance are unpaid; periodic treatments are paid from day 1', () => {
    expect(sickPay({ days: 5, dailyWage: 500, balance: 2 })).toMatchObject({
      amount: 250,
      daysCharged: 2,
    });
    expect(sickPay({ days: 3, dailyWage: 500, periodicTreatment: true }).amount).toBe(1500);
  });
});

describe('annual leave', () => {
  it('5-day week: 12 days for years 1-5, 14, 15, then +1 up to 20', () => {
    const table = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 20].map(
      y => annualLeaveDays({ seniorityYear: y, workDaysPerWeek: 5 }).workingDays,
    );
    expect(table).toEqual([12, 12, 12, 12, 12, 14, 15, 16, 17, 18, 19, 20, 20, 20, 20]);
  });

  it('6-day week: 14 days for years 1-5, 16, 18, then +1 up to 24', () => {
    const table = [1, 5, 6, 7, 8, 9, 12, 13, 14].map(
      y => annualLeaveDays({ seniorityYear: y, workDaysPerWeek: 6 }).workingDays,
    );
    expect(table).toEqual([14, 14, 16, 18, 19, 20, 23, 24, 24]);
  });

  it('calendar days, the pre-2017 table and minors', () => {
    expect(annualLeaveDays({ seniorityYear: 7, workDaysPerWeek: 5 }).calendarDays).toBe(21);
    expect(annualLeaveDays({ seniorityYear: 1, workDaysPerWeek: 5, year: 2015 })).toEqual({
      calendarDays: 14,
      workingDays: 10,
    });
    expect(annualLeaveDays({ seniorityYear: 1, workDaysPerWeek: 5, minor: true })).toEqual({
      calendarDays: 18,
      workingDays: 14,
    });
  });

  it('monthly accrual', () => {
    expect(monthlyLeaveAccrual({ seniorityYear: 1, workDaysPerWeek: 5 })).toBe(1);
    expect(monthlyLeaveAccrual({ seniorityYear: 1, workDaysPerWeek: 5, jobPercentage: 50 })).toBe(
      0.5,
    );
    expect(monthlyLeaveAccrual({ seniorityYear: 1, workDaysPerWeek: 6 })).toBe(1.1667);
  });
});

describe('severance', () => {
  it('a month per year; section 14 at 8.33% covers all, at 6% covers 72%', () => {
    expect(severancePay({ lastMonthlySalary: 20000, years: 5 })).toEqual({
      full: 100000,
      coveredShare: 0,
      dueFromEmployer: 100000,
    });
    expect(severancePay({ lastMonthlySalary: 20000, years: 5, section14: true })).toMatchObject({
      coveredShare: 1,
      dueFromEmployer: 0,
    });
    expect(
      severancePay({ lastMonthlySalary: 20000, years: 5, section14: true, section14DepositPct: 6 }),
    ).toMatchObject({
      coveredShare: 0.72,
      dueFromEmployer: 28000,
    });
    expect(severancePay({ lastMonthlySalary: 20000, years: 2.5 }).full).toBe(50000);
  });
});
