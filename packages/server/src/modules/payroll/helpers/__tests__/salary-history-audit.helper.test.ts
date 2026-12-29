import { describe, expect, it } from 'vitest';
import {
  classifyAuditedMonths,
  copiedSalaryMonthFindings,
  incompleteYtdFindings,
  salaryRowAsWorkerMonth,
  type ComparedSalaryRow,
} from '../salary-history-audit.helper.js';

describe('classifyAuditedMonths', () => {
  const months = ['2026-01', '2026-02', '2026-03'];

  it('marks a month checked only when something in it was audited', () => {
    const result = classifyAuditedMonths(
      months,
      new Map([
        ['2026-01', 2],
        ['2026-03', 1],
      ]),
    );
    expect(result).toEqual({
      checkedMonths: ['2026-01', '2026-03'],
      uncheckedMonths: ['2026-02'],
    });
  });

  it('leaves a month unchecked when every row of it was skipped', () => {
    // rows of other businesses, or rows the audit could not rebuild, never reach the count
    const result = classifyAuditedMonths(months, new Map([['2026-02', 0]]));
    expect(result.checkedMonths).toEqual([]);
    expect(result.uncheckedMonths).toEqual(months);
  });

  it('keeps the order of the range', () => {
    const result = classifyAuditedMonths(months, new Map(months.map(month => [month, 1])));
    expect(result).toEqual({ checkedMonths: months, uncheckedMonths: [] });
  });

  it('handles an empty range', () => {
    expect(classifyAuditedMonths([], new Map())).toEqual({
      checkedMonths: [],
      uncheckedMonths: [],
    });
  });
});

function record(employeeId: string, overrides: Partial<ComparedSalaryRow> = {}): ComparedSalaryRow {
  return {
    employee_id: employeeId,
    month: '2026-03',
    direct_payment_amount: '9000',
    base_salary: '12000',
    global_additional_hours: null,
    bonus: null,
    gift: null,
    recovery: null,
    vacation_takeout: null,
    travel_and_subsistence: null,
    tax_amount: '1000',
    social_security_amount_employee: '300',
    social_security_amount_employer: '400',
    health_payment_amount: '200',
    pension_employee_amount: '720',
    pension_employer_amount: '780',
    compensations_employer_amount: '1000',
    training_fund_employee_amount: '300',
    training_fund_employer_amount: '900',
    zkufot: 0,
    vacation_days_balance: 0,
    sickness_days_balance: 0,
    work_days: 20,
    ...overrides,
  };
}

describe('copiedSalaryMonthFindings', () => {
  const A = 'worker-a';
  const B = 'worker-b';
  const C = 'worker-c';

  it('flags a month that repeats a one-off amount of the month before', () => {
    const march = [record(A, { gift: '1500' }), record(B)];
    const findings = copiedSalaryMonthFindings(
      ['2026-03', '2026-04'],
      new Map([
        ['2026-03', march],
        ['2026-04', march.map(row => ({ ...row, month: '2026-04' }))],
      ]),
    );
    expect(findings.map(finding => [finding.workerId, finding.month, finding.code])).toEqual([
      [A, '2026-04', 'SALARY_RECORDS_COPIED'],
      [B, '2026-04', 'SALARY_RECORDS_COPIED'],
    ]);
  });

  it('flags three or more identical records even without one-off amounts', () => {
    const rows = [record(A), record(B), record(C)];
    const findings = copiedSalaryMonthFindings(
      ['2026-03', '2026-04'],
      new Map([
        ['2026-03', rows],
        ['2026-04', rows],
      ]),
    );
    expect(findings).toHaveLength(3);
  });

  it('accepts two fixed salaries that repeat for real', () => {
    const rows = [record(A), record(B)];
    expect(
      copiedSalaryMonthFindings(
        ['2026-03', '2026-04'],
        new Map([
          ['2026-03', rows],
          ['2026-04', rows],
        ]),
      ),
    ).toEqual([]);
  });

  it('accepts a month where any amount differs', () => {
    const rows = [record(A, { gift: '100' }), record(B), record(C)];
    expect(
      copiedSalaryMonthFindings(
        ['2026-03', '2026-04'],
        new Map([
          ['2026-03', rows],
          ['2026-04', [record(A, { gift: '100' }), record(B, { tax_amount: '1001' }), record(C)]],
        ]),
      ),
    ).toEqual([]);
  });

  it('skips a month whose employees changed, or that has no records', () => {
    const rows = [record(A, { gift: '1' }), record(B)];
    expect(
      copiedSalaryMonthFindings(
        ['2026-03', '2026-04', '2026-05'],
        new Map([
          ['2026-03', rows],
          ['2026-04', [record(A, { gift: '1' })]],
        ]),
      ),
    ).toEqual([]);
  });
});

describe('incompleteYtdFindings', () => {
  const payslip = (
    month: `${number}-${number}`,
    monthsCounted: number,
    startDate = '2020-01-01',
  ) => ({ workerId: 'worker-a', month, monthsCounted, startDate });

  it('flags a payslip that counts fewer months than the worker was employed in', () => {
    const findings = incompleteYtdFindings([
      payslip('2026-02', 2),
      // March was not stored when April was finalized, and May continues from April
      payslip('2026-04', 3),
      payslip('2026-05', 4),
    ]);
    expect(findings.map(({ workerId, month, code }) => [workerId, month, code])).toEqual([
      ['worker-a', '2026-04', 'YTD_MONTH_MISSING'],
      ['worker-a', '2026-05', 'YTD_MONTH_MISSING'],
    ]);
    expect(findings[0].message).toContain('count 3 of the 4 months of employment');
  });

  it('counts from the month the worker started in, and anew in January', () => {
    expect(
      incompleteYtdFindings([payslip('2026-07', 2, '2026-06-15'), payslip('2027-01', 1)]),
    ).toEqual([]);
    expect(incompleteYtdFindings([payslip('2026-07', 1, '2026-06-15')])).toHaveLength(1);
  });
});

describe('salaryRowAsWorkerMonth', () => {
  it('passes reserve duty pay to the audit as its own pay item', () => {
    const worker = {
      terms: { globalOvertimePensionable: false },
      inputs: {},
    } as unknown as Parameters<typeof salaryRowAsWorkerMonth>[0];
    const month = salaryRowAsWorkerMonth(worker, record(A_WORKER, { reserve_duty_pay: '500' }));
    expect(month.inputs.payItems).toContainEqual(
      expect.objectContaining({ code: 'RESERVE_DUTY_PAY', amount: 500 }),
    );
  });
});

const A_WORKER = 'worker-a';
