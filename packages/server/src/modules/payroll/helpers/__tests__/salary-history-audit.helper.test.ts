import { describe, expect, it } from 'vitest';
import type { YearMonth } from '../month.helper.js';
import { calculateWorkerMonth, type PayslipResult } from '../payroll-engine.js';
import {
  classifyAuditedMonths,
  copiedSalaryMonthFindings,
  incompleteYtdFindings,
  salaryRowAsWorkerMonth,
  type ComparedSalaryRow,
} from '../salary-history-audit.helper.js';
import { buildYtdState } from '../ytd-state.helper.js';
import { workerMonth } from './payroll-fixtures.js';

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
  const ALL_YEAR = Array.from(
    { length: 12 },
    (_, index) => `2026-${String(index + 1).padStart(2, '0')}`,
  );

  /** Finalizes months of a worker in the order given, each from the payslips stored by then. */
  function worker(months: readonly YearMonth[], { startDate = '2020-01-01', endDate = null as string | null } = {}) {
    const payslips: PayslipResult[] = [];
    for (const month of months) {
      const state = buildYtdState({ month, payslips, salaryRows: [], context: { startDate } });
      payslips.push(calculateWorkerMonth(workerMonth({ month, startDate, endDate }), state));
    }
    return { workerId: 'worker-a', startDate, endDate, payslips };
  }
  const found = (...args: Parameters<typeof incompleteYtdFindings>) =>
    incompleteYtdFindings(...args).map(({ workerId, month, code, severity, message }) => {
      expect([workerId, code]).toEqual(['worker-a', 'YTD_MONTH_MISSING']);
      return [month, severity, message];
    });

  const withoutRecordOf = (month: string, missing: string) =>
    `The finalized payslip of ${month} was calculated without any record of ${missing}, so its year-to-date amounts are incomplete.`;
  const startedInJune = { startDate: '2026-06-15' };

  it('names the payslip that makes up for a month stored late', () => {
    const june = worker(['2026-07', '2026-06', '2026-08', '2026-09'], startedInJune);
    const july = [
      '2026-07',
      'INFO',
      `${withoutRecordOf('2026-07', '2026-06')} The payslip of 2026-08 makes up for it.`,
    ];
    expect(found(june, ALL_YEAR)).toEqual([july]);
    // also when that payslip is not in the months that are audited
    expect(found(june, ['2026-06', '2026-07'])).toEqual([july]);
    expect(found(june, ['2026-08', '2026-09'])).toEqual([]);
  });

  it('warns about every payslip until one makes up for them', () => {
    const next =
      'The next payslip of the tax year makes up for it once the missing payroll is stored.';
    expect(found(worker(['2026-07', '2026-08'], startedInJune), ALL_YEAR)).toEqual([
      ['2026-07', 'WARNING', `${withoutRecordOf('2026-07', '2026-06')} ${next}`],
      ['2026-08', 'WARNING', `${withoutRecordOf('2026-08', '2026-06')} ${next}`],
    ]);
    // stored since, June still waits for a payslip
    expect(found(worker(['2026-07', '2026-06'], startedInJune), ALL_YEAR)).toEqual([
      ['2026-07', 'WARNING', `${withoutRecordOf('2026-07', '2026-06')} ${next}`],
    ]);
  });

  it('names the first payslip that counts all of the months left out', () => {
    // May is stored after June was, and only after August is finalized
    const months = ['2026-07', '2026-06', '2026-08', '2026-05', '2026-09'] as const;
    expect(found(worker(months, { startDate: '2026-05-01' }), ALL_YEAR)).toEqual([
      [
        '2026-06',
        'INFO',
        `${withoutRecordOf('2026-06', '2026-05')} The payslip of 2026-09 makes up for it.`,
      ],
      [
        '2026-07',
        'INFO',
        `${withoutRecordOf('2026-07', '2026-05, 2026-06')} The payslip of 2026-09 makes up for it.`,
      ],
      [
        '2026-08',
        'INFO',
        `${withoutRecordOf('2026-08', '2026-05')} The payslip of 2026-09 makes up for it.`,
      ],
    ]);
  });

  it('says when no payslip of the tax year is left to make up for it', () => {
    const none = 'No payslip of the tax year comes after it to make up for that.';
    // December, and a worker who left; January starts another tax year
    expect(
      found(worker(['2026-12', '2026-11', '2027-01'], { startDate: '2026-11-01' }), [
        ...ALL_YEAR,
        '2027-01',
      ]),
    ).toEqual([['2026-12', 'WARNING', `${withoutRecordOf('2026-12', '2026-11')} ${none}`]]);
    expect(
      found(worker(['2026-07'], { ...startedInJune, endDate: '2026-07-20' }), ALL_YEAR),
    ).toEqual([['2026-07', 'WARNING', `${withoutRecordOf('2026-07', '2026-06')} ${none}`]]);
  });

  it('counts from the month the worker started in, and anew in January', () => {
    expect(found(worker(['2026-06', '2026-07'], startedInJune), ALL_YEAR)).toEqual([]);
    expect(found(worker(['2026-12', '2027-01'], { startDate: '2026-12-01' }), ['2027-01'])).toEqual(
      [],
    );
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
