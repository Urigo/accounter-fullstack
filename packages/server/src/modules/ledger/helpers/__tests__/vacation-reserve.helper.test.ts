import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { EmployeeFactsProvider } from '../../../payroll/providers/employee-facts.provider.js';
import { EmployeesProvider } from '../../../salaries/providers/employees.provider.js';
import { LeaveBalancesProvider } from '../../../salaries/providers/leave-balances.provider.js';
import { SalariesProvider } from '../../../salaries/providers/salaries.provider.js';
import { AVERAGE_MONTHLY_WORK_DAYS } from '../../../../shared/constants.js';
import { LedgerProvider } from '../../providers/ledger.provider.js';
import {
  buildVacationReserveSchedule,
  calculateVacationReserveAmount,
  DEFAULT_DIVISOR_SIX_DAY_WEEK,
  employerCostRate,
  vacationDailyWage,
  type VacationReserveSettings,
} from '../vacation-reserve.helper.js';

/* All names, IDs and amounts below are made up. */
const EMPLOYEE_NAME = 'Zebulon';

type Row = Record<string, string | null>;

/** A month of an imported salary record: days taken, no balance. */
function salary(employee: string, month: string, fields: Row = {}): Row {
  return {
    employee_id: employee,
    month,
    job_percentage: '100',
    hours: null,
    hourly_rate: null,
    base_salary: '10000',
    global_additional_hours: '0',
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

function year(employee: string, y: number, fields: Row = {}): Row[] {
  return Array.from({ length: 12 }, (_, i) =>
    salary(employee, `${y}-${String(i + 1).padStart(2, '0')}`, fields),
  );
}

interface Terms {
  effective_from: string;
  work_days_per_week: number;
  pay_basis: string;
  base_salary: string;
  global_overtime_amount: string | null;
  job_percentage: string;
}

const TERMS: Terms = {
  effective_from: '2024-01',
  work_days_per_week: 5,
  pay_basis: 'MONTHLY',
  base_salary: '10000',
  global_overtime_amount: null,
  job_percentage: '100',
};

interface Employee {
  business_id: string;
  start_work_date: string;
  end_work_date?: string | null;
}

function makeInjector(params: {
  salaries: Row[];
  employees?: Employee[];
  openings?: Row[];
  terms?: Record<string, Partial<Terms>[]>;
  funds?: Record<
    string,
    {
      effective_from: string;
      fund_kind: string;
      section_14: boolean;
      section_14_from?: string | null;
    }[]
  >;
  ledger?: Row[];
  /** The business's settings; employer costs are left out unless a test turns them on. */
  settings?: Partial<VacationReserveSettings>;
}) {
  const settings = { includeEmployerCosts: false, employerCostRate: null, ...params.settings };
  const employees = (params.employees ?? [{ business_id: 'employee', start_work_date: '2024-01-01' }]).map(
    employee => ({ first_name: EMPLOYEE_NAME, end_work_date: null, ...employee }),
  );
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: 'owner',
          salaries: {
            vacationReserveExpensesTaxCategoryId: 'vacation-expenses',
            vacationReserveTaxCategoryId: 'vacation-reserve',
            vacationReserveDivisorFiveDayWeek: settings.divisorFiveDayWeek ?? null,
            vacationReserveDivisorSixDayWeek: settings.divisorSixDayWeek ?? null,
            vacationReserveEmployerCostRate: settings.employerCostRate,
            vacationReserveIncludeEmployerCosts: settings.includeEmployerCosts,
          },
        }),
      },
    ],
    [SalariesProvider, { getSalaryRecordsByDates: async () => params.salaries }],
    [EmployeesProvider, { getEmployeesByEmployerLoader: { load: async () => employees } }],
    [
      LeaveBalancesProvider,
      { getLeaveBalancesByOwner: async () => params.openings ?? [] },
    ],
    [
      EmployeeFactsProvider,
      {
        termsByWorkerLoader: () => ({
          load: async (id: string) =>
            (params.terms?.[id] ?? []).map(version => ({ ...TERMS, ...version })),
        }),
        fundAccountsByWorkerLoader: () => ({
          load: async (id: string) => params.funds?.[id] ?? [],
        }),
      },
    ],
    [
      LedgerProvider,
      { getLedgerRecordsByFinancialEntityIdLoader: { load: async () => params.ledger ?? [] } },
    ],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

const DAILY = 10_000 / AVERAGE_MONTHLY_WORK_DAYS;

describe('calculateVacationReserveAmount', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reserves the walked year-end balance at the daily wage (imported history from the start of work)', async () => {
    const salaries = year('employee', 2024);
    salaries[5].vacation_days_taken = '2';
    const { vacationReserveAmount } = await calculateVacationReserveAmount(
      makeInjector({ salaries }),
      2024,
    );
    expect(vacationReserveAmount).toBe(Math.round(10 * DAILY));
  });

  it('books only the change from the reserve booked before', async () => {
    const { vacationReserveAmount } = await calculateVacationReserveAmount(
      makeInjector({
        salaries: [...year('employee', 2024), ...year('employee', 2025)],
        ledger: [
          {
            value_date: '2024-12-31',
            credit_entity1: 'vacation-reserve',
            debit_entity1: 'vacation-expenses',
            credit_local_amount1: String(Math.round(12 * DAILY)),
          },
        ],
      }),
      2025,
    );
    expect(vacationReserveAmount).toBe(Math.round(24 * DAILY) - Math.round(12 * DAILY));
  });

  it('logs no employee names or amounts', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(method =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
    const { vacationReserveAmount } = await calculateVacationReserveAmount(
      makeInjector({ salaries: year('employee', 2024) }),
      2024,
    );
    expect(vacationReserveAmount).not.toBe(0);
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('refuses to guess: one error naming every employee by id, with what is missing', async () => {
    const error = await calculateVacationReserveAmount(
      makeInjector({
        employees: [
          // history starts years after the start of work, and no opening balance
          { business_id: 'late-history', start_work_date: '2019-03-01' },
          // no salary record at all
          { business_id: 'no-records', start_work_date: '2024-01-01' },
          // early months without days taken
          { business_id: 'unknown-taken', start_work_date: '2024-01-01' },
          { business_id: 'fine', start_work_date: '2024-01-01' },
        ],
        salaries: [
          ...year('late-history', 2024),
          ...year('unknown-taken', 2024).map((row, i) =>
            i < 2 ? { ...row, vacation_days_taken: null } : row,
          ),
          ...year('fine', 2024),
        ],
      }),
      2024,
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(GraphQLError);
    const message = (error as GraphQLError).message;
    expect(message).toContain('late-history: salary records start in 2024-01, after the start of work (2019-03)');
    expect(message).toContain('no-records: ');
    expect(message).toContain('unknown-taken: days taken are not recorded for 2024-01, 2024-02');
    expect(message).not.toContain('fine:');
    expect(message).not.toContain(EMPLOYEE_NAME);
  });

  it('uses an opening balance for history that does not reach the start of work', async () => {
    const { vacationReserveAmount } = await calculateVacationReserveAmount(
      makeInjector({
        employees: [{ business_id: 'employee', start_work_date: '2019-03-01' }],
        salaries: year('employee', 2024),
        openings: [
          {
            employee_id: 'employee',
            as_of_month: '2023-12',
            vacation_days: '30',
            sickness_days: null,
          },
        ],
      }),
      2024,
    );
    // seniority year 5 then 6 (from March): 12 / 12 × 2 + 14 / 12 × 10
    const accrued = (12 / 12) * 2 + (14 / 12) * 10;
    expect(vacationReserveAmount).toBe(Math.round((30 + accrued) * DAILY));
  });

  it('carries imported months into payroll-engine months for one employee', async () => {
    const salaries = [
      ...year('employee', 2024),
      salary('employee', '2025-01', {
        vacation_days_accrued: '1',
        vacation_days_taken: '3',
        vacation_days_balance: '10',
      }),
      ...year('employee', 2025).slice(1),
    ];
    const schedule = await buildVacationReserveSchedule(makeInjector({ salaries }), 2025);
    const [line] = schedule.lines;
    expect(line.anchor).toEqual({ kind: 'RECORD', month: '2025-01', days: 10 });
    expect(line.days).toBeCloseTo(21, 2);
    expect(line.warnings).toEqual([]);
    expect(schedule.totalReserve).toBe(Math.round(21 * DAILY));
  });

  it('applies part-time once: accrual by job percentage, at a full-time daily wage', async () => {
    const salaries = year('employee', 2024, { job_percentage: '50', base_salary: '5000' });
    const schedule = await buildVacationReserveSchedule(makeInjector({ salaries }), 2024);
    expect(schedule.lines[0].days).toBeCloseTo(6, 2);
    expect(schedule.lines[0].dailyWage).toBeCloseTo(DAILY, 2);
    expect(schedule.totalReserve).toBe(Math.round(6 * DAILY));
  });

  it('follows a change of job percentage month by month', async () => {
    const salaries = [
      ...year('employee', 2024, { job_percentage: '50', base_salary: '5000' }).slice(0, 6),
      ...year('employee', 2024).slice(6),
    ];
    const schedule = await buildVacationReserveSchedule(makeInjector({ salaries }), 2024);
    expect(schedule.lines[0].days).toBeCloseTo(9, 2);
    expect(schedule.totalReserve).toBe(Math.round(9 * DAILY));
  });

  it('reserves an hourly employee by hours share and a full day of the average hourly pay', async () => {
    const salaries = year('employee', 2024, {
      job_percentage: '0',
      hours: '91',
      hourly_rate: '50',
      base_salary: '4550',
    });
    const schedule = await buildVacationReserveSchedule(makeInjector({ salaries }), 2024);
    // a full day of a 42-hour, 5-day week
    const daily = 50 * 8.4;
    expect(schedule.lines[0].days).toBeCloseTo(6, 2);
    expect(schedule.totalReserve).toBe(Math.round(6 * daily));
  });

  it('values an hourly part-week worker by a day of the 5-day week the balance is counted in', async () => {
    const salaries = year('employee', 2024, {
      job_percentage: '0',
      hours: '91',
      hourly_rate: '50',
      base_salary: '4550',
    });
    const schedule = await buildVacationReserveSchedule(
      makeInjector({
        salaries,
        terms: { employee: [{ effective_from: '2024-01', work_days_per_week: 3 }] },
      }),
      2024,
    );
    // 8.4 hours, as for a 5-day week, not 42 / 3 = 14
    expect(schedule.lines[0].dailyWage).toBeCloseTo(50 * 8.4, 2);
    expect(schedule.lines[0].days).toBeCloseTo(6, 2);
  });

  it('divides a 6-day week employee by 25 working days', async () => {
    const salaries = year('employee', 2024);
    const schedule = await buildVacationReserveSchedule(
      makeInjector({
        salaries,
        terms: { employee: [{ effective_from: '2024-01', work_days_per_week: 6 }] },
      }),
      2024,
    );
    const [line] = schedule.lines;
    expect(line.workDaysPerWeek).toBe(6);
    expect(line.dailyWage).toBeCloseTo(10_000 / DEFAULT_DIVISOR_SIX_DAY_WEEK, 2);
    // a 6-day week earns 14 working days a year in the first years
    expect(line.days).toBeCloseTo(14, 2);
  });

  it('uses the statutory rates past 5 and 9 years', async () => {
    const employees = [{ business_id: 'employee', start_work_date: '2017-01-01' }];
    const salaries = Array.from({ length: 10 }, (_, i) => year('employee', 2017 + i)).flat();
    const schedule = await buildVacationReserveSchedule(
      makeInjector({ salaries, employees }),
      2026,
    );
    expect(schedule.lines[0].days).toBeCloseTo(60 + 14 + 15 + 16 + 17 + 18, 1);
  });

  it('subtracts redeemed days and warns on a payout without days', async () => {
    const salaries = year('employee', 2024);
    salaries[3] = { ...salaries[3], vacation_takeout: '1000', vacation_days_redeemed: '2' };
    salaries[8] = { ...salaries[8], vacation_takeout: '500' };
    const schedule = await buildVacationReserveSchedule(makeInjector({ salaries }), 2024);
    const [line] = schedule.lines;
    expect(line.redeemed).toBe(2);
    expect(line.days).toBeCloseTo(10, 2);
    expect(line.warnings).toEqual([
      'vacation was paid out in 2024-09 without the number of days redeemed',
    ]);
  });

  it('reserves an employee hired during the year for the months worked, the start month in part', async () => {
    const schedule = await buildVacationReserveSchedule(
      makeInjector({
        employees: [{ business_id: 'employee', start_work_date: '2024-07-15' }],
        salaries: year('employee', 2024).slice(6),
      }),
      2024,
    );
    // July from the 15th is 17 of 31 days, half a day, then five full months
    expect(schedule.lines[0].days).toBeCloseTo(5.5, 2);
  });

  it('leaves out an employee who left during the year, so the change releases their reserve', async () => {
    const schedule = await buildVacationReserveSchedule(
      makeInjector({
        employees: [
          { business_id: 'leaver', start_work_date: '2023-01-01', end_work_date: '2024-06-30' },
          { business_id: 'employee', start_work_date: '2024-01-01' },
        ],
        salaries: [...year('leaver', 2023), ...year('leaver', 2024).slice(0, 6), ...year('employee', 2024)],
        ledger: [
          {
            value_date: '2023-12-31',
            credit_entity1: 'vacation-reserve',
            debit_entity1: 'vacation-expenses',
            credit_local_amount1: '5000',
          },
        ],
      }),
      2024,
    );
    expect(schedule.lines.map(line => line.employeeId)).toEqual(['employee']);
    expect(schedule.change).toBe(Math.round(12 * DAILY) - 5000);
  });

  it('floors a negative balance at 0 and warns', async () => {
    const salaries = year('employee', 2024);
    salaries[11].vacation_days_taken = '20';
    const schedule = await buildVacationReserveSchedule(makeInjector({ salaries }), 2024);
    const [line] = schedule.lines;
    expect(line.days).toBeCloseTo(-8, 2);
    expect(line.amount).toBe(0);
    expect(line.warnings[0]).toContain('negative');
  });

  it('warns about months with no salary record', async () => {
    const salaries = year('employee', 2024).filter(row => row.month !== '2024-08');
    const schedule = await buildVacationReserveSchedule(makeInjector({ salaries }), 2024);
    expect(schedule.lines[0].days).toBeCloseTo(11, 2);
    expect(schedule.lines[0].warnings).toEqual([
      'no salary record for 2024-08: nothing accrued in those months',
    ]);
  });

  it('names the employee by id when the December salary record has no regular pay', async () => {
    const salaries = year('employee', 2024);
    salaries[11].base_salary = '0';
    const error = await calculateVacationReserveAmount(makeInjector({ salaries }), 2024).catch(
      (e: unknown) => e,
    );
    expect((error as GraphQLError).message).toContain(
      'employee employee: the salary record of 2024-12 has no regular pay',
    );
  });

  it('checks the wage against December: no earlier month stands in for a missing one', async () => {
    const salaries = year('employee', 2024).slice(0, 11);
    const error = await calculateVacationReserveAmount(makeInjector({ salaries }), 2024).catch(
      (e: unknown) => e,
    );
    expect((error as GraphQLError).message).toContain(
      'employee employee: no salary record for 2024-12',
    );
  });

  it('values a balance at the wage of December, not of a later or other month', async () => {
    const salaries = year('employee', 2024).map((row, i) =>
      i === 11 ? row : { ...row, base_salary: '8000' },
    );
    const schedule = await buildVacationReserveSchedule(makeInjector({ salaries }), 2024);
    expect(schedule.lines[0].wageMonth).toBe('2024-12');
    expect(schedule.lines[0].dailyWage).toBeCloseTo(DAILY, 2);
  });

  it('values a prorated or unpaid December at the wage of the employment terms', async () => {
    const prorated = year('employee', 2024);
    prorated[11].base_salary = '4000';
    const fromTerms = await buildVacationReserveSchedule(
      makeInjector({ salaries: prorated, terms: { employee: [{}] } }),
      2024,
    );
    expect(fromTerms.lines[0].dailyWage).toBeCloseTo(DAILY, 2);
    expect(fromTerms.lines[0].warnings).toEqual([]);

    const unpaid = year('employee', 2024);
    unpaid[11].base_salary = '0';
    const onLeave = await buildVacationReserveSchedule(
      makeInjector({ salaries: unpaid, terms: { employee: [{ base_salary: '12000' }] } }),
      2024,
    );
    expect(onLeave.lines[0].dailyWage).toBeCloseTo(12_000 / AVERAGE_MONTHLY_WORK_DAYS, 2);
    expect(onLeave.lines[0].warnings[0]).toContain('has no regular pay');
    expect(onLeave.totalReserve).not.toBeNull();
  });

  it('averages hourly pay: the higher of the last 3 months and the year', async () => {
    const hourly = (rate: string) => ({
      job_percentage: '0',
      hours: '182',
      hourly_rate: rate,
      base_salary: String(Number(rate) * 182),
    });
    const raised = year('employee', 2024).map((row, i) => ({
      ...row,
      ...hourly(i >= 9 ? '60' : '40'),
    }));
    const lastThree = await buildVacationReserveSchedule(
      makeInjector({ salaries: raised }),
      2024,
    );
    expect(lastThree.lines[0].dailyWage).toBeCloseTo(60 * 8.4, 2);

    const cut = year('employee', 2024).map((row, i) => ({
      ...row,
      ...hourly(i >= 9 ? '40' : '60'),
    }));
    // a short December does not lower it either
    cut[11].hours = '10';
    const wholeYear = await buildVacationReserveSchedule(makeInjector({ salaries: cut }), 2024);
    const yearAverage = (9 * 182 * 60 + 2 * 182 * 40 + 10 * 40) / (11 * 182 + 10);
    expect(wholeYear.lines[0].dailyWage).toBeCloseTo(yearAverage * 8.4, 2);
    expect(wholeYear.lines[0].dailyWageBasis).toContain('of the year');
  });

  it('divides by the business’s working days when it sets them', async () => {
    const schedule = await buildVacationReserveSchedule(
      makeInjector({
        employees: [
          { business_id: 'five', start_work_date: '2024-01-01' },
          { business_id: 'six', start_work_date: '2024-01-01' },
        ],
        salaries: [...year('five', 2024), ...year('six', 2024)],
        terms: { six: [{ work_days_per_week: 6 }] },
        settings: { divisorFiveDayWeek: 22, divisorSixDayWeek: 26 },
      }),
      2024,
    );
    const [five, six] = schedule.lines;
    expect(five.dailyWage).toBeCloseTo(10_000 / 22, 2);
    expect(six.dailyWage).toBeCloseTo(10_000 / 26, 2);
  });

  it('adds each employee’s employer costs from the December record by default', async () => {
    const salaries = year('employee', 2024).map(row => ({
      ...row,
      social_security_amount_employer: '760',
      pension_employer_amount: '650',
      pension_employer_percentage: 6.5,
      compensations_employer_amount: '833',
      compensations_employer_percentage: 8.33,
      training_fund_employer_amount: '750',
      training_fund_employer_percentage: 7.5,
    })) as unknown as Row[];
    const schedule = await buildVacationReserveSchedule(
      makeInjector({ salaries, settings: { includeEmployerCosts: true } }),
      2024,
    );
    const [line] = schedule.lines;
    expect(line.employerCostRate).toBeCloseTo(7.6 + 6.5 + 8.33 + 7.5, 2);
    expect(line.vacationPay).toBe(Math.round(12 * DAILY));
    expect(line.employerCosts).toBe(Math.round((line.vacationPay! * line.employerCostRate!) / 100));
    expect(line.amount).toBe(line.vacationPay! + line.employerCosts!);

    const withPension = async (
      section14: { section_14: boolean; section_14_from?: string },
    ): Promise<typeof line> => {
      const { lines } = await buildVacationReserveSchedule(
        makeInjector({
          salaries,
          settings: { includeEmployerCosts: true },
          funds: {
            employee: [{ effective_from: '2024-01', fund_kind: 'PENSION', ...section14 }],
          },
        }),
        2024,
      );
      return lines[0];
    };
    const noSection14 = await withPension({ section_14: false });
    expect(noSection14.employerCostRate).toBeCloseTo(7.6 + 6.5 + 7.5, 2);
    expect(noSection14.employerCostBasis).toContain('severance not included');

    // Section 14 from a date counts once it applies: by the end of the year, not after it
    const fromDecember = await withPension({ section_14: true, section_14_from: '2024-12-31' });
    expect(fromDecember.employerCostRate).toBeCloseTo(7.6 + 6.5 + 8.33 + 7.5, 2);
    const fromNextYear = await withPension({ section_14: true, section_14_from: '2025-01-01' });
    expect(fromNextYear.employerCostRate).toBeCloseTo(7.6 + 6.5 + 7.5, 2);
  });

  it('leaves employer costs out unless the business turns them on, and derives them for a rate of 0', async () => {
    const salaries = year('employee', 2024).map(record => ({
      ...record,
      social_security_amount_employer: '760',
      pension_employer_amount: '650',
      pension_employer_percentage: 6.5,
    })) as unknown as Row[];
    const off = await buildVacationReserveSchedule(makeInjector({ salaries }), 2024);
    expect(off.lines[0].employerCostRate).toBe(0);
    expect(off.lines[0].employerCosts).toBe(0);
    expect(off.lines[0].amount).toBe(off.lines[0].vacationPay);
    expect(off.lines[0].employerCostBasis).toContain('not included');
    expect(off.lines[0].warnings).toEqual([]);

    // a flat rate alone does not turn them on
    const rateOnly = await buildVacationReserveSchedule(
      makeInjector({ salaries, settings: { employerCostRate: 15 } }),
      2024,
    );
    expect(rateOnly.lines[0].employerCosts).toBe(0);

    const derived = await buildVacationReserveSchedule(
      makeInjector({ salaries, settings: { includeEmployerCosts: true, employerCostRate: 0 } }),
      2024,
    );
    expect(derived.lines[0].employerCostRate).toBeGreaterThan(0);
    expect(derived.lines[0].employerCostBasis).toContain('employer contributions of 2024-12');
  });

  it('uses the business’s flat employer cost rate when it sets one', async () => {
    const schedule = await buildVacationReserveSchedule(
      makeInjector({ salaries: year('employee', 2024), settings: { includeEmployerCosts: true, employerCostRate: 15 } }),
      2024,
    );
    expect(schedule.lines[0].amount).toBe(
      Math.round(12 * DAILY) + Math.round(Math.round(12 * DAILY) * 0.15),
    );
  });

  it('warns when the December record has no employer contributions to derive costs from', async () => {
    const schedule = await buildVacationReserveSchedule(
      makeInjector({ salaries: year('employee', 2024), settings: { includeEmployerCosts: true } }),
      2024,
    );
    expect(schedule.lines[0].employerCosts).toBe(0);
    expect(schedule.lines[0].warnings).toEqual([
      'the salary record of 2024-12 has no employer contributions: no employer costs are added',
    ]);
  });
});

describe('vacationDailyWage', () => {
  const row = (month: string, fields: Row = {}) =>
    salary('employee', month, fields) as never;

  it('falls back to the hourly rate of the terms only when no month has hours', () => {
    const wage = vacationDailyWage({
      year: 2024,
      rows: [row('2024-12', { job_percentage: '0', hours: '0', hourly_rate: '55' })],
      terms: [{ ...TERMS, pay_basis: 'HOURLY', base_salary: '50' }],
      workDaysPerWeek: 5,
    });
    expect(wage).toMatchObject({ dailyWage: 50 * 8.4 });
    expect('warnings' in wage && wage.warnings[0]).toContain('no hours were recorded in 2024');
  });

  it('has no wage for an hourly worker with no hours and no terms', () => {
    expect(
      vacationDailyWage({
        year: 2024,
        rows: [row('2024-12', { job_percentage: '0', hours: '0', base_salary: null })],
        terms: [],
        workDaysPerWeek: 5,
      }),
    ).toEqual({ problem: 'no hours with an hourly rate were recorded in 2024, to average the hourly pay' });
  });

  it('takes a 6-day week’s hourly day as 7 hours', () => {
    expect(
      vacationDailyWage({
        year: 2024,
        rows: [row('2024-12', { job_percentage: '0', hours: '100', hourly_rate: '50' })],
        terms: [],
        workDaysPerWeek: 6,
      }),
    ).toMatchObject({ dailyWage: 350 });
  });
});

describe('employerCostRate', () => {
  it('has no derived rate without a December record', () => {
    expect(employerCostRate({ decemberRow: undefined })).toBeNull();
  });

  it('reads a record without rates as amounts over the base salary', () => {
    const result = employerCostRate({
      decemberRow: salary('employee', '2024-12', {
        pension_employer_amount: '650',
        compensations_employer_amount: '833',
      }) as never,
    });
    expect(result?.rate).toBeCloseTo(6.5 + 8.33, 2);
  });
});

describe('a year that has not ended', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is estimated from the latest salary record, and needs December’s once it ended', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2024-09-15T10:00:00Z') });
    const salaries = year('employee', 2024).slice(0, 8);
    salaries[7] = { ...salaries[7], base_salary: '12000' };

    const { lines, totalReserve } = await buildVacationReserveSchedule(
      makeInjector({ salaries }),
      2024,
    );
    // 8 of the year's 12 days, at August's wage
    expect(lines[0]!.days).toBeCloseTo(8, 2);
    expect(lines[0]!.wageMonth).toBe('2024-08');
    expect(lines[0]!.problems).toEqual([]);
    expect(lines[0]!.warnings).toContain(
      'there is no salary record for 2024-12 yet: an estimate, valued at the one of 2024-08',
    );
    expect(totalReserve).toBe(Math.round((8 * 12_000) / AVERAGE_MONTHLY_WORK_DAYS));

    vi.setSystemTime(new Date('2025-01-01T10:00:00Z'));
    const ended = await buildVacationReserveSchedule(makeInjector({ salaries }), 2024);
    expect(ended.totalReserve).toBeNull();
    expect(ended.lines[0]!.problems[0]).toContain('no salary record for 2024-12');
  });

  it('starts from the last record of the year before, and averages hours to the latest month', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2025-01-10T10:00:00Z') });
    const salaries = year('employee', 2024);
    const { lines } = await buildVacationReserveSchedule(makeInjector({ salaries }), 2025);
    expect(lines[0]).toMatchObject({ wageMonth: '2024-12', problems: [] });

    vi.setSystemTime(new Date('2024-09-15T10:00:00Z'));
    const hourly = year('employee', 2024, { job_percentage: '0', hours: '100', hourly_rate: '50' })
      .slice(0, 8)
      .map((row, index) => (index >= 5 ? { ...row, hourly_rate: '60' } : row));
    const schedule = await buildVacationReserveSchedule(makeInjector({ salaries: hourly }), 2024);
    // June to August, not the year's lower average
    expect(schedule.lines[0]!.dailyWage).toBe(60 * 8.4);
  });
});
