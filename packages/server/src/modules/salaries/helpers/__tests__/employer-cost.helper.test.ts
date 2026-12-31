import { describe, expect, it } from 'vitest';
import {
  byYear,
  employerCostBreakdownOfSalaryRecord,
  employerCostOfSalaryRecord,
  employerCostTotal,
  monthsWithSalaryRecords,
  salaryMonthYear,
  weightedHeadcount,
} from '../employer-cost.helper.js';

/* All amounts below are made up. */

const fullRecord = {
  base_salary: '10000.00',
  global_additional_hours: '250.50',
  bonus: '1000.00',
  gift: '200.00',
  recovery: '300.00',
  vacation_takeout: '150.25',
  travel_and_subsistence: '400.00',
  social_security_amount_employer: '700.00',
  pension_employer_amount: '650.00',
  compensations_employer_amount: '833.00',
  training_fund_employer_amount: '750.00',
};

function monthsOf(year: number, from = 1, to = 12) {
  return Array.from({ length: to - from + 1 }, (_, i) => {
    const month = String(from + i).padStart(2, '0');
    return `${year}-${month}`;
  });
}

function rows(year: number, jobPercentage: string | null, from = 1, to = 12) {
  return monthsOf(year, from, to).map(month => ({
    month,
    job_percentage: jobPercentage,
    base_salary: '10000.00',
    social_security_amount_employer: '500.00',
  }));
}

describe('employerCostBreakdownOfSalaryRecord', () => {
  it('splits a record into gross salary and the employer-side contributions', () => {
    expect(employerCostBreakdownOfSalaryRecord(fullRecord)).toEqual({
      // base + additional hours + bonus + gift + recovery + vacation takeout + travel
      salaryExpense: 12300.75,
      socialSecurityEmployer: 700,
      pensionEmployer: 650,
      compensationsEmployer: 833,
      trainingFundEmployer: 750,
    });
  });

  it('counts missing amounts as zero', () => {
    expect(employerCostBreakdownOfSalaryRecord({ base_salary: '5000.00' })).toEqual({
      salaryExpense: 5000,
      socialSecurityEmployer: 0,
      pensionEmployer: 0,
      compensationsEmployer: 0,
      trainingFundEmployer: 0,
    });
    expect(employerCostBreakdownOfSalaryRecord({})).toEqual({
      salaryExpense: 0,
      socialSecurityEmployer: 0,
      pensionEmployer: 0,
      compensationsEmployer: 0,
      trainingFundEmployer: 0,
    });
  });

  it('accepts numbers as well as numeric strings', () => {
    expect(
      employerCostBreakdownOfSalaryRecord({ base_salary: 4000, pension_employer_amount: 260 }),
    ).toMatchObject({ salaryExpense: 4000, pensionEmployer: 260 });
  });

  it('ignores employee-side deductions', () => {
    const withDeductions = {
      ...fullRecord,
      social_security_amount_employee: '500.00',
      health_payment_amount: '300.00',
      tax_amount: '1200.00',
      pension_employee_amount: '600.00',
      training_fund_employee_amount: '250.00',
      zkufot: 120,
    };
    expect(employerCostBreakdownOfSalaryRecord(withDeductions)).toEqual(
      employerCostBreakdownOfSalaryRecord(fullRecord),
    );
  });
});

describe('employerCostOfSalaryRecord', () => {
  it('adds the gross salary and every employer contribution', () => {
    expect(employerCostOfSalaryRecord(fullRecord)).toBeCloseTo(12300.75 + 700 + 650 + 833 + 750, 2);
  });

  it('is zero for an empty record', () => {
    expect(employerCostOfSalaryRecord({})).toBe(0);
  });
});

describe('salaryMonthYear', () => {
  it('reads the year of a yyyy-MM month', () => {
    expect(salaryMonthYear('2024-03')).toBe(2024);
    expect(salaryMonthYear('2024-12')).toBe(2024);
  });

  it('reads the year of a yyyy-mm-dd value by its prefix, not as a UTC date', () => {
    expect(salaryMonthYear('2024-01-01')).toBe(2024);
    expect(salaryMonthYear('2023-12-31')).toBe(2023);
  });

  it('returns undefined for anything else', () => {
    expect(salaryMonthYear('')).toBeUndefined();
    expect(salaryMonthYear('March 2024')).toBeUndefined();
    expect(salaryMonthYear('2024')).toBeUndefined();
    expect(salaryMonthYear('2024-3')).toBeUndefined();
  });
});

describe('byYear', () => {
  it('groups records by the year of their month, in ascending year order', () => {
    const grouped = byYear([
      { month: '2024-02', id: 'a' },
      { month: '2022-11', id: 'b' },
      { month: '2024-01', id: 'c' },
      { month: '2023-06', id: 'd' },
    ]);

    expect([...grouped.keys()]).toEqual([2022, 2023, 2024]);
    expect(grouped.get(2024)?.map(row => row.id)).toEqual(['a', 'c']);
    expect(grouped.get(2022)?.map(row => row.id)).toEqual(['b']);
  });

  it('returns an empty map for no rows and skips unreadable months', () => {
    expect(byYear([]).size).toBe(0);
    expect(byYear([{ month: 'n/a' }]).size).toBe(0);
  });
});

describe('weightedHeadcount', () => {
  it('counts a full-time employee paid for the whole year as one', () => {
    expect(weightedHeadcount(rows(2024, '100.00'), 2024)).toBe(1);
  });

  it('counts a mid-year joiner by the months employed', () => {
    // July to December: 6 months at 100%
    expect(weightedHeadcount(rows(2024, '100.00', 7, 12), 2024)).toBe(0.5);
  });

  it('weights a part-time employee by the job percentage', () => {
    expect(weightedHeadcount(rows(2024, '50.00'), 2024)).toBe(0.5);
  });

  it('combines a part-time mid-year joiner', () => {
    // 3 months at 50%: 1.5 employee-months of 12
    expect(weightedHeadcount(rows(2024, '50.00', 10, 12), 2024)).toBe(0.125);
  });

  it('sums over several employees', () => {
    const all = [
      ...rows(2024, '100.00'),
      ...rows(2024, '100.00', 4, 12),
      ...rows(2024, '50.00'),
    ];
    // 12 + 9 + 6 employee-months of 12
    expect(weightedHeadcount(all, 2024)).toBe(2.25);
  });

  it('treats a missing job percentage as 100', () => {
    expect(weightedHeadcount(rows(2024, null), 2024)).toBe(1);
    expect(
      weightedHeadcount([{ month: '2024-01', base_salary: '9000.00' }], 2024),
    ).toBeCloseTo(1 / 12, 10);
  });

  it('is null, not zero, for a year with no rows', () => {
    expect(weightedHeadcount([], 2024)).toBeNull();
    expect(weightedHeadcount(rows(2023, '100.00'), 2024)).toBeNull();
  });

  it('is zero for a year whose only record is at a 0% job percentage', () => {
    expect(weightedHeadcount([{ ...rows(2024, '0.00', 1, 1)[0] }], 2024)).toBe(0);
  });

  it('does not count a settlement-only record without a base salary', () => {
    const settlement = { month: '2024-07', job_percentage: '100.00', vacation_takeout: '3000.00' };
    const all = [...rows(2024, '100.00', 1, 6), { ...settlement, base_salary: null }];
    expect(weightedHeadcount(all, 2024)).toBe(0.5);
    expect(weightedHeadcount([...all, { ...settlement, month: '2024-08', base_salary: '0.00' }], 2024)).toBe(0.5);
  });

  it('is zero, not null, for a year with only settlement-only records', () => {
    expect(
      weightedHeadcount([{ month: '2024-02', job_percentage: '100.00', base_salary: null }], 2024),
    ).toBe(0);
  });

  it('ignores records of other years', () => {
    const all = [...rows(2023, '100.00'), ...rows(2024, '100.00', 1, 6), ...rows(2025, '100.00')];
    expect(weightedHeadcount(all, 2024)).toBe(0.5);
    expect(weightedHeadcount(all, 2022)).toBeNull();
  });
});

describe('employerCostTotal', () => {
  it('sums the employer cost of the year', () => {
    // 12 months of 10000 gross and 500 employer national insurance
    expect(employerCostTotal(rows(2024, '100.00'), 2024)).toBe(126000);
  });

  it('covers a partial year', () => {
    expect(employerCostTotal(rows(2024, '100.00', 7, 12), 2024)).toBe(63000);
  });

  it('is null, not zero, for a year with no rows', () => {
    expect(employerCostTotal([], 2024)).toBeNull();
    expect(employerCostTotal(rows(2023, '100.00'), 2024)).toBeNull();
  });

  it('is zero for a year whose records carry no amounts', () => {
    expect(employerCostTotal([{ month: '2024-01' }], 2024)).toBe(0);
  });

  it('counts a settlement-only record, whose cost is real', () => {
    const settlement = {
      month: '2024-07',
      base_salary: null,
      vacation_takeout: '3000.00',
      social_security_amount_employer: '150.00',
    };
    expect(employerCostTotal([...rows(2024, '100.00', 1, 6), settlement], 2024)).toBe(
      63000 + 3150,
    );
  });

  it('ignores records of other years', () => {
    const all = [...rows(2023, '100.00'), ...rows(2024, '100.00', 1, 3), ...rows(2025, '100.00')];
    expect(employerCostTotal(all, 2024)).toBe(31500);
    expect(employerCostTotal(all, 2022)).toBeNull();
  });

  it('uses the same cost per record as employerCostOfSalaryRecord', () => {
    const month = { month: '2024-05', ...fullRecord };
    expect(employerCostTotal([month], 2024)).toBe(employerCostOfSalaryRecord(month));
  });
});

describe('monthsWithSalaryRecords', () => {
  it('is 0 for no rows', () => {
    expect(monthsWithSalaryRecords([], 2024)).toBe(0);
  });

  it('is 12 for a full year', () => {
    expect(monthsWithSalaryRecords(rows(2024, '100.00'), 2024)).toBe(12);
  });

  it('counts months, not records, when several employees are paid each month', () => {
    const employees = ['a', 'b', 'c'];
    const all = monthsOf(2024, 7, 12).flatMap(month =>
      employees.map(employee => ({ month, employee_id: employee, base_salary: '8000.00' })),
    );
    expect(all).toHaveLength(18);
    expect(monthsWithSalaryRecords(all, 2024)).toBe(6);
  });

  it('counts a settlement-only record in an otherwise empty month', () => {
    const settlement = { month: '2024-07', base_salary: null, vacation_takeout: '3000.00' };
    expect(monthsWithSalaryRecords([...rows(2024, '100.00', 1, 6), settlement], 2024)).toBe(7);
    expect(monthsWithSalaryRecords([settlement], 2024)).toBe(1);
  });

  it('ignores records of other years', () => {
    const all = [...rows(2023, '100.00'), ...rows(2024, '100.00', 1, 3), ...rows(2025, '100.00')];
    expect(monthsWithSalaryRecords(all, 2024)).toBe(3);
    expect(monthsWithSalaryRecords(all, 2022)).toBe(0);
  });

  it('reads a yyyy-mm-dd month by its prefix and counts it once with the yyyy-MM form', () => {
    expect(
      monthsWithSalaryRecords([{ month: '2024-03-01' }, { month: '2024-03' }], 2024),
    ).toBe(1);
  });

  it('ignores a month that cannot be read', () => {
    const all = [
      { month: '2024-01' },
      { month: 'March 2024' },
      { month: '' },
      { month: '2024-3' },
      { month: '2024-00' },
      { month: '2024-13' },
    ];
    expect(monthsWithSalaryRecords(all, 2024)).toBe(1);
  });
});
