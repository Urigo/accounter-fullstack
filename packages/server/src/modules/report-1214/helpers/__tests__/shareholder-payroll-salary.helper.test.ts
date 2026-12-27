import { describe, expect, it } from 'vitest';
import {
  findShareholderWorker,
  payrollSalariesByWorker,
  shareholderPayrollSalary,
  type ShareholderSalaryRecord,
} from '../shareholder-payroll-salary.helper.js';

const WORKER = '00000000-0000-0000-0000-0000000000a1';
const OTHER_WORKER = '00000000-0000-0000-0000-0000000000a2';

function record(
  month: string,
  overrides: Partial<ShareholderSalaryRecord> = {},
): ShareholderSalaryRecord {
  return { month, employee_id: WORKER, base_salary: '10000.00', ...overrides };
}

describe('payrollSalariesByWorker', () => {
  it('splits the gross salary of the year into months 1-9 and 10-12', () => {
    const months = Array.from({ length: 12 }, (_, index) =>
      record(`2025-${String(index + 1).padStart(2, '0')}`),
    );
    expect(payrollSalariesByWorker(months, 2025).get(WORKER)).toEqual({
      salaryMonths1To9: 90_000,
      salaryMonths10To12: 30_000,
    });
  });

  it('counts every gross component and no employer cost or imputed benefit', () => {
    const salaries = payrollSalariesByWorker(
      [
        {
          ...record('2025-03'),
          global_additional_hours: '1000',
          bonus: '500',
          gift: '100',
          recovery: '200',
          vacation_takeout: '300',
          reserve_duty_pay: '50',
          travel_and_subsistence: '250.55',
          social_security_amount_employer: '700',
          pension_employer_amount: '650',
          compensations_employer_amount: '833',
          training_fund_employer_amount: '750',
          // not in the record type: an imputed benefit is not salary
          ...({ zkufot: 400 } as object),
        },
      ],
      2025,
    );
    expect(salaries.get(WORKER)).toEqual({ salaryMonths1To9: 12_401, salaryMonths10To12: 0 });
  });

  it('rounds each sum once, after adding up, to whole shekels', () => {
    const salaries = payrollSalariesByWorker(
      [
        record('2025-01', { base_salary: '100.4' }),
        record('2025-02', { base_salary: '100.4' }),
        record('2025-10', { base_salary: '-100.5' }),
      ],
      2025,
    );
    // 200.8, not 100 + 100
    expect(salaries.get(WORKER)).toEqual({ salaryMonths1To9: 201, salaryMonths10To12: -101 });
  });

  it('keeps workers apart and ignores other years and unreadable months', () => {
    const salaries = payrollSalariesByWorker(
      [
        record('2025-09-01'),
        record('2025-10'),
        record('2024-12'),
        record('2026-01'),
        record('2025-13'),
        record('garbage'),
        record('2025-12', { employee_id: OTHER_WORKER, base_salary: '7000' }),
      ],
      2025,
    );
    expect(salaries.get(WORKER)).toEqual({ salaryMonths1To9: 10_000, salaryMonths10To12: 10_000 });
    expect(salaries.get(OTHER_WORKER)).toEqual({ salaryMonths1To9: 0, salaryMonths10To12: 7000 });
    expect(salaries.size).toBe(2);
  });
});

describe('findShareholderWorker', () => {
  const workers = [
    { business_id: WORKER, national_id: '12345678' },
    { business_id: OTHER_WORKER, national_id: null },
  ];

  it('matches the ID number, zero-padded', () => {
    expect(findShareholderWorker({ idNumber: '012345678', businessId: null }, workers)).toBe(
      workers[0],
    );
  });

  it('prefers the linked business over the ID number', () => {
    expect(
      findShareholderWorker({ idNumber: '012345678', businessId: OTHER_WORKER }, workers),
    ).toBe(workers[1]);
  });

  it('finds nothing for a shareholder that is not a worker', () => {
    expect(
      findShareholderWorker({ idNumber: '999999998', businessId: 'not-a-worker' }, workers),
    ).toBeUndefined();
  });
});

describe('shareholderPayrollSalary', () => {
  const payroll = {
    workers: [
      { business_id: WORKER, national_id: '012345678' },
      { business_id: OTHER_WORKER, national_id: '000000018' },
    ],
    salariesByWorker: new Map([[WORKER, { salaryMonths1To9: 90_000, salaryMonths10To12: 30_000 }]]),
  };

  it('gives the salary of the shareholder that is a worker', () => {
    expect(shareholderPayrollSalary({ idNumber: '012345678', businessId: null }, payroll)).toEqual({
      salaryMonths1To9: 90_000,
      salaryMonths10To12: 30_000,
    });
  });

  it('gives null for a worker without salary records in the year, and for a non-worker', () => {
    expect(shareholderPayrollSalary({ idNumber: '000000018', businessId: null }, payroll)).toBeNull();
    expect(shareholderPayrollSalary({ idNumber: '111111118', businessId: null }, payroll)).toBeNull();
  });
});
