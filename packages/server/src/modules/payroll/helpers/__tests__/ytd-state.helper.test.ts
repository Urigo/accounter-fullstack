import { describe, expect, it } from 'vitest';
import { emptyYtdState, type YtdState } from '../payroll-engine.js';
import {
  addSalaryRowToYtd,
  buildYtdState,
  incompletePayslipBefore,
  missingMonthsOfYear,
  type SalaryHistoryRow,
} from '../ytd-state.helper.js';

function salaryRow(month: string, overrides: Partial<SalaryHistoryRow> = {}): SalaryHistoryRow {
  return {
    month,
    base_salary: '10000',
    global_additional_hours: null,
    bonus: null,
    gift: null,
    recovery: null,
    vacation_takeout: null,
    travel_and_subsistence: '300',
    tax_amount: '900',
    social_security_amount_employee: '350',
    social_security_amount_employer: '480',
    health_payment_amount: '310',
    pension_employee_amount: '600',
    pension_employer_amount: '650',
    compensations_employer_amount: '833',
    training_fund_employee_amount: null,
    training_fund_employer_amount: null,
    zkufot: null,
    vacation_days_balance: '12',
    sickness_days_balance: '18',
    ...overrides,
  };
}

function storedYtd(overrides: Partial<YtdState>): YtdState {
  return { ...emptyYtdState(2026), ...overrides };
}

describe('addSalaryRowToYtd', () => {
  it('adds the ledger gross and every deduction of a salary row', () => {
    const state = addSalaryRowToYtd(
      emptyYtdState(2026),
      salaryRow('2026-01', { zkufot: '250' }),
    );
    expect(state.gross).toBe(10_300);
    expect(state.taxableIncome).toBe(10_550);
    expect(state.imputedIncome).toBe(250);
    expect(state.insurableIncome).toBe(10_550);
    expect(state.incomeTax).toBe(900);
    expect(state.nationalInsurance).toBe(350);
    expect(state.employerNationalInsurance).toBe(480);
    expect(state.health).toBe(310);
    expect(state.pensionEmployee).toBe(600);
    expect(state.severance).toBe(833);
    expect(state.payslips).toBe(1);
    expect(state.blRecentMonths).toEqual([{ month: '2026-01', insurableIncome: 10_550 }]);
    expect(state.lastMonth).toBe('2026-01');
    expect(state.source).toBe('SALARY_RECORDS');
  });
});

describe('buildYtdState leave balances', () => {
  /** An imported month: days taken, no balance. */
  const imported = (month: string, taken: string) =>
    salaryRow(month, {
      vacation_days_balance: null,
      sickness_days_balance: null,
      vacation_days_taken: taken,
      sickness_days_taken: '0',
      job_percentage: '100',
    });

  it('does not read an imported month with no leave taken as a balance of 0', () => {
    const rows = [imported('2026-01', '0'), imported('2026-02', '0')];
    const state = buildYtdState({
      month: '2026-03',
      payslips: [],
      salaryRows: rows,
      context: {
        startDate: '2020-01-01',
        leave: {
          rows,
          openings: [{ as_of_month: '2025-12', vacation_days: '10', sickness_days: '30' }],
        },
      },
    });
    // 10 + two months of the seventh seniority year (15 working days a year), none taken
    expect(state.vacationBalance).toBeCloseTo(12.5, 4);
    expect(state.sickBalance).toBe(33);
  });

  it('leaves the balance unknown when imported history does not reach the start of work', () => {
    const rows = [imported('2026-01', '0')];
    const state = buildYtdState({
      month: '2026-02',
      payslips: [],
      salaryRows: rows,
      context: { startDate: '2020-01-01', leave: { rows, openings: [] } },
    });
    expect(state.vacationBalance).toBeNull();
    expect(state.sickBalance).toBeNull();
  });

  it('walks the whole history from the start of work, beyond the 11 months of the tax state', () => {
    const rows = [
      ...Array.from({ length: 12 }, (_, i) =>
        imported(`2024-${String(i + 1).padStart(2, '0')}`, i === 5 ? '2' : '0'),
      ),
      imported('2025-01', '0'),
    ];
    const state = buildYtdState({
      month: '2025-02',
      payslips: [],
      salaryRows: rows.slice(-11),
      context: { startDate: '2024-01-01', leave: { rows, openings: [] } },
    });
    expect(state.vacationBalance).toBeCloseTo(13 - 2, 2);
    expect(state.sickBalance).toBe(19.5);
  });

  it('continues from a payroll-engine month into later imported months', () => {
    const rows = [
      salaryRow('2026-01', {
        vacation_days_balance: '7',
        vacation_days_accrued: '1',
        vacation_days_taken: '0',
        sickness_days_balance: '18',
      }),
      imported('2026-02', '1'),
    ];
    const state = buildYtdState({
      month: '2026-03',
      payslips: [],
      salaryRows: rows,
      context: { startDate: '2024-01-01', leave: { rows, openings: [] } },
    });
    expect(state.vacationBalance).toBeCloseTo(7 + 1 - 1, 2);
    expect(state.sickBalance).toBe(19.5);
  });
});

describe('buildYtdState', () => {
  it('starts a tax year empty, keeping the earlier months for Bituach Leumi spreading', () => {
    const state = buildYtdState({
      month: '2026-01',
      payslips: [],
      salaryRows: [salaryRow('2025-12'), salaryRow('2024-12')],
    });
    expect(state).toEqual({
      ...emptyYtdState(2026),
      blRecentMonths: [{ month: '2025-12', insurableIncome: 10_300 }],
      vacationBalance: 12,
      sickBalance: 18,
    });
  });

  it('counts the credit points an imported month applied, so they are not caught up', () => {
    const state = buildYtdState({
      month: '2026-03',
      payslips: [],
      salaryRows: [salaryRow('2026-01'), salaryRow('2026-02')],
      context: { startDate: '2020-01-01', creditPointsOfMonth: () => 2.25 },
    });
    expect(state.creditPointsApplied).toBe(4.5);
    expect(state.personalCredit).toBeGreaterThan(0);
  });

  it('derives the pension wage from the deposit and its rate', () => {
    const state = buildYtdState({
      month: '2026-02',
      payslips: [],
      salaryRows: [salaryRow('2026-01', { pension_employee_percentage: '6' })],
    });
    expect(state.pensionableWage).toBe(10_000);
  });

  it('carries a payslip of the previous tax year into the new one for balances and spreading', () => {
    const state = buildYtdState({
      month: '2026-02',
      payslips: [
        {
          month: '2025-12',
          ytd: {
            ...emptyYtdState(2025),
            gross: 120_000,
            lastMonth: '2025-12',
            vacationBalance: 9,
            sickBalance: 20,
            blRecentMonths: [{ month: '2025-12', insurableIncome: 10_000 }],
          },
        },
      ],
      salaryRows: [salaryRow('2026-01')],
    });
    expect(state.taxYear).toBe(2026);
    expect(state.gross).toBe(10_300);
    expect(state.blRecentMonths.map(record => record.month)).toEqual(['2025-12', '2026-01']);
    expect(state.vacationBalance).toBe(12);
  });

  it('sums the salary records of earlier months of the same year only', () => {
    const state = buildYtdState({
      month: '2026-04',
      payslips: [],
      salaryRows: [
        salaryRow('2025-12'),
        salaryRow('2026-02'),
        salaryRow('2026-01'),
        salaryRow('2026-03'),
        salaryRow('2026-04'),
        salaryRow('2026-05'),
      ],
    });
    expect(state.payslips).toBe(3);
    expect(state.gross).toBe(30_900);
    expect(state.incomeTax).toBe(2700);
    expect(state.lastMonth).toBe('2026-03');
    expect(state.source).toBe('SALARY_RECORDS');
  });

  it('starts from the latest finalized payslip and adds only later salary records', () => {
    const state = buildYtdState({
      month: '2026-05',
      payslips: [
        {
          month: '2026-02',
          ytd: storedYtd({ payslips: 2, gross: 20_000, incomeTax: 1500, lastMonth: '2026-02' }),
        },
        {
          month: '2026-01',
          ytd: storedYtd({ payslips: 1, gross: 10_000, incomeTax: 700, lastMonth: '2026-01' }),
        },
        // another tax year: ignored
        {
          month: '2025-12',
          ytd: { ...emptyYtdState(2025), payslips: 12, gross: 999_999 },
        },
      ],
      salaryRows: [
        // covered by the payslip of February
        salaryRow('2026-01'),
        salaryRow('2026-02'),
        // after it
        salaryRow('2026-03'),
        salaryRow('2026-04'),
      ],
    });
    expect(state.payslips).toBe(4);
    expect(state.gross).toBe(40_600);
    expect(state.incomeTax).toBe(3300);
    expect(state.taxYear).toBe(2026);
    expect(state.lastMonth).toBe('2026-04');
    expect(state.source).toBe('MIXED');
  });

  it('uses the payslip alone when no salary record follows it', () => {
    const state = buildYtdState({
      month: '2026-03',
      payslips: [{ month: '2026-02', ytd: storedYtd({ payslips: 2, gross: 20_000 }) }],
      salaryRows: [salaryRow('2026-02')],
    });
    expect(state.gross).toBe(20_000);
    expect(state.source).toBe('PAYSLIPS');
  });
});

describe('missingMonthsOfYear', () => {
  const missing = (
    month: `${number}-${number}`,
    startDate: string,
    { payslips = [] as string[], records = [] as string[] } = {},
  ) =>
    missingMonthsOfYear({
      month,
      payslips: payslips.map(stored => ({ month: stored, ytd: emptyYtdState(2026) })),
      salaryRows: records.map(stored => salaryRow(stored)),
      context: { startDate },
    });

  it('names every earlier month of the tax year with neither a payslip nor a salary record', () => {
    expect(
      missing('2026-06', '2020-01-01', {
        payslips: ['2026-01', '2026-04'],
        records: ['2025-12', '2026-02', '2026-06', '2026-07'],
      }),
    ).toEqual(['2026-03', '2026-05']);
    expect(missing('2026-04', '2020-01-01')).toEqual(['2026-01', '2026-02', '2026-03']);
  });

  it('starts from the month the worker started in', () => {
    expect(missing('2026-06', '2026-04-20')).toEqual(['2026-04', '2026-05']);
    expect(missing('2026-06', '2026-04-20', { records: ['2026-04', '2026-05'] })).toEqual([]);
    expect(missing('2026-06', '2026-06-01')).toEqual([]);
  });

  it('is empty in January, whatever the year before has', () => {
    expect(missing('2026-01', '2020-01-01')).toEqual([]);
  });
});

describe('incompletePayslipBefore', () => {
  type Month = `${number}-${number}`;
  /** `monthsCounted` has each stored payslip with how many months its year-to-date counts. */
  const incomplete = (
    month: Month,
    startDate: string,
    monthsCounted: Record<Month, number>,
    records: string[] = [],
  ) =>
    incompletePayslipBefore({
      month,
      payslips: Object.entries(monthsCounted).map(([stored, payslips]) => ({
        month: stored,
        ytd: { ...emptyYtdState(Number(stored.slice(0, 4))), payslips },
      })),
      salaryRows: records.map(stored => salaryRow(stored)),
      context: { startDate },
    });

  it('is the payslip the month continues from, when it leaves out a month of employment', () => {
    expect(incomplete('2026-08', '2026-06-01', { '2026-07': 1 })).toBe('2026-07');
    // entered since, June is still not in the amounts of July's payslip
    expect(incomplete('2026-08', '2026-06-01', { '2026-07': 1 }, ['2026-06'])).toBe('2026-07');
    expect(incomplete('2026-09', '2020-01-01', { '2026-02': 2, '2026-05': 3 })).toBe('2026-05');
  });

  it('is null when the latest payslip counts them all', () => {
    expect(incomplete('2026-08', '2026-06-01', { '2026-06': 1, '2026-07': 2 })).toBeNull();
    expect(incomplete('2026-08', '2026-06-01', { '2026-06': 1 })).toBeNull();
    expect(incomplete('2026-09', '2026-06-01', { '2026-07': 1, '2026-08': 3 })).toBeNull();
    expect(incomplete('2026-08', '2026-06-01', {}, ['2026-06', '2026-07'])).toBeNull();
    // a payslip of the month itself, or of a later one, is not what it continues from
    expect(incomplete('2026-07', '2026-06-01', { '2026-07': 1, '2026-08': 1 })).toBeNull();
  });

  it('is null in January: the amounts start from nothing', () => {
    expect(incomplete('2027-01', '2020-01-01', { '2026-12': 3 })).toBeNull();
  });
});
