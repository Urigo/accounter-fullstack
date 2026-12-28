import { describe, expect, it } from 'vitest';
import {
  normalizeWorkerNationalId,
  payrollSalariesByWorker,
  resolveShareholderPayrollSalaries,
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

describe('normalizeWorkerNationalId', () => {
  it('pads digits to 9 and ignores the dashes and spaces payroll IDs are typed with', () => {
    expect(normalizeWorkerNationalId('12345678')).toBe('012345678');
    expect(normalizeWorkerNationalId('01234567-8')).toBe('012345678');
    expect(normalizeWorkerNationalId(' 0123 4567 8 ')).toBe('012345678');
    // an en dash, and the right-to-left marks an ID pasted from Hebrew text carries
    expect(normalizeWorkerNationalId('01234567\u20138')).toBe('012345678');
    expect(normalizeWorkerNationalId('\u200f012345678\u200f')).toBe('012345678');
  });

  it('gives null for a missing ID and for one that is not a number (a passport)', () => {
    expect(normalizeWorkerNationalId(null)).toBeNull();
    expect(normalizeWorkerNationalId('')).toBeNull();
    expect(normalizeWorkerNationalId('AB1234567')).toBeNull();
    expect(normalizeWorkerNationalId('1234567890')).toBeNull();
  });
});

describe('resolveShareholderPayrollSalaries', () => {
  const THIRD_WORKER = '00000000-0000-0000-0000-0000000000a3';
  const SALARY = { salaryMonths1To9: 90_000, salaryMonths10To12: 30_000 };
  const OTHER_SALARY = { salaryMonths1To9: 45_000, salaryMonths10To12: 15_000 };
  const NOTHING = { salary: null, paidWorkerIds: [] };
  const LINKED = { workerId: WORKER, nationalId: '012345678' };

  const payrollOf = (
    workers: Array<{ business_id: string; national_id: string | null }>,
    salaries: Array<[string, { salaryMonths1To9: number; salaryMonths10To12: number }]>,
  ) => ({ workers, salariesByWorker: new Map(salaries) });

  it('matches a worker by its ID number, zero-padded and with dashes', () => {
    const payroll = payrollOf(
      [
        { business_id: WORKER, national_id: '1234567-8' },
        { business_id: OTHER_WORKER, national_id: null },
      ],
      [
        [WORKER, SALARY],
        [OTHER_WORKER, OTHER_SALARY],
      ],
    );
    expect(
      resolveShareholderPayrollSalaries(
        [
          { idNumber: '012345678', businessId: null },
          { idNumber: '111111118', businessId: null },
        ],
        payroll,
      ),
    ).toEqual([{ salary: SALARY, paidWorkerIds: [WORKER] }, NOTHING]);
  });

  it('takes the linked worker, also when the ID number differs', () => {
    const payroll = payrollOf(
      [{ business_id: WORKER, national_id: '012345678' }],
      [[WORKER, SALARY]],
    );
    expect(
      resolveShareholderPayrollSalaries([{ idNumber: '999999964', businessId: WORKER }], payroll),
    ).toEqual([{ salary: SALARY, paidWorkerIds: [WORKER], linkedWorker: LINKED }]);
  });

  it('gives null for a worker without a salary record in the year, and for a non-worker', () => {
    const payroll = payrollOf(
      [{ business_id: WORKER, national_id: '000000018' }],
      [[OTHER_WORKER, SALARY]],
    );
    expect(
      resolveShareholderPayrollSalaries(
        [
          { idNumber: '000000018', businessId: null },
          { idNumber: '111111118', businessId: 'not-a-worker' },
        ],
        payroll,
      ),
    ).toEqual([NOTHING, NOTHING]);
  });

  it('does not give the worker linked to one row to the row that carries its ID number', () => {
    const payroll = payrollOf(
      [{ business_id: WORKER, national_id: '012345678' }],
      [[WORKER, SALARY]],
    );
    const linked = { idNumber: '999999964', businessId: WORKER };
    const sameId = { idNumber: '012345678', businessId: null };
    // whichever row comes first, the linked one has the salary
    expect(resolveShareholderPayrollSalaries([linked, sameId], payroll)).toEqual([
      { salary: SALARY, paidWorkerIds: [WORKER], linkedWorker: LINKED },
      { ...NOTHING, countedElsewhere: { row: 0, by: 'idNumber' } },
    ]);
    expect(resolveShareholderPayrollSalaries([sameId, linked], payroll)).toEqual([
      { ...NOTHING, countedElsewhere: { row: 1, by: 'idNumber' } },
      { salary: SALARY, paidWorkerIds: [WORKER], linkedWorker: LINKED },
    ]);
  });

  it('counts one worker once when two rows are linked to it', () => {
    const payroll = payrollOf(
      [{ business_id: WORKER, national_id: null }],
      [[WORKER, SALARY]],
    );
    expect(
      resolveShareholderPayrollSalaries(
        [
          { idNumber: '999999964', businessId: WORKER },
          { idNumber: '999999964', businessId: WORKER },
        ],
        payroll,
      ),
    ).toEqual([
      { salary: SALARY, paidWorkerIds: [WORKER], linkedWorker: { workerId: WORKER, nationalId: null } },
      { ...NOTHING, countedElsewhere: { row: 0, by: 'link' } },
    ]);
  });

  it('adds up the workers that share the ID number of a row', () => {
    const payroll = payrollOf(
      [
        { business_id: WORKER, national_id: '012345678' },
        { business_id: OTHER_WORKER, national_id: '12345678' },
        // no salary record in the year: not counted
        { business_id: THIRD_WORKER, national_id: '012345678' },
      ],
      [
        [WORKER, SALARY],
        [OTHER_WORKER, OTHER_SALARY],
      ],
    );
    const summed = {
      salary: { salaryMonths1To9: 135_000, salaryMonths10To12: 45_000 },
      paidWorkerIds: [WORKER, OTHER_WORKER],
    };
    expect(
      resolveShareholderPayrollSalaries([{ idNumber: '012345678', businessId: null }], payroll),
    ).toEqual([summed]);
    // a link to one of them does not drop the other
    expect(
      resolveShareholderPayrollSalaries(
        [{ idNumber: '012345678', businessId: OTHER_WORKER }],
        payroll,
      ),
    ).toEqual([
      {
        ...summed,
        paidWorkerIds: [OTHER_WORKER, WORKER],
        linkedWorker: { workerId: OTHER_WORKER, nationalId: '012345678' },
      },
    ]);
  });

  it('never matches an all-zero ID or a placeholder ID', () => {
    const payroll = payrollOf(
      [
        { business_id: WORKER, national_id: '0' },
        { business_id: OTHER_WORKER, national_id: '999999964' },
        { business_id: THIRD_WORKER, national_id: '999999998' },
      ],
      [
        [WORKER, SALARY],
        [OTHER_WORKER, SALARY],
        [THIRD_WORKER, SALARY],
      ],
    );
    expect(
      resolveShareholderPayrollSalaries(
        [
          { idNumber: '000000000', businessId: null },
          { idNumber: '999999964', businessId: null },
          { idNumber: '999999964', businessId: null },
          { idNumber: '999999998', businessId: null },
        ],
        payroll,
      ),
    ).toEqual([NOTHING, NOTHING, NOTHING, NOTHING]);
  });

  it('sees only the workers it is given: the same ID at another tenant is not in the list', () => {
    // the provider hands over the owner's own workers; a salary record of a worker that is not
    // among them (another tenant's, with the same national ID) is never read
    const payroll = payrollOf(
      [{ business_id: WORKER, national_id: '012345678' }],
      [
        [WORKER, SALARY],
        [OTHER_WORKER, OTHER_SALARY],
      ],
    );
    expect(
      resolveShareholderPayrollSalaries([{ idNumber: '012345678', businessId: null }], payroll),
    ).toEqual([{ salary: SALARY, paidWorkerIds: [WORKER] }]);
  });
});
