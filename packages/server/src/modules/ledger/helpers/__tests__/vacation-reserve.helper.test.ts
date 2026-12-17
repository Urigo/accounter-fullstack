import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { EmployeeFactsProvider } from '../../../payroll/providers/employee-facts.provider.js';
import { EmployeesProvider } from '../../../salaries/providers/employees.provider.js';
import { LeaveBalancesProvider } from '../../../salaries/providers/leave-balances.provider.js';
import { SalariesProvider } from '../../../salaries/providers/salaries.provider.js';
import {
  AVERAGE_MONTHLY_WORK_DAYS,
  AVERAGE_MONTHLY_WORK_HOURS,
} from '../../../../shared/constants.js';
import { LedgerProvider } from '../../providers/ledger.provider.js';
import {
  buildVacationReserveSchedule,
  calculateVacationReserveAmount,
  fullTimeDailyWage,
  MONTHLY_WORK_DAYS_SIX_DAY_WEEK,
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

interface Employee {
  business_id: string;
  start_work_date: string;
  end_work_date?: string | null;
}

function makeInjector(params: {
  salaries: Row[];
  employees?: Employee[];
  openings?: Row[];
  terms?: Record<string, { effective_from: string; work_days_per_week: number }[]>;
  ledger?: Row[];
}) {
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
          load: async (id: string) => params.terms?.[id] ?? [],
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

  it('reserves an hourly employee by hours share and a full-time day of the hourly rate', async () => {
    const salaries = year('employee', 2024, {
      job_percentage: '0',
      hours: '91',
      hourly_rate: '50',
      base_salary: '4550',
    });
    const schedule = await buildVacationReserveSchedule(makeInjector({ salaries }), 2024);
    const daily = (50 * AVERAGE_MONTHLY_WORK_HOURS) / AVERAGE_MONTHLY_WORK_DAYS;
    expect(schedule.lines[0].days).toBeCloseTo(6, 2);
    expect(schedule.totalReserve).toBe(Math.round(6 * daily));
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
    expect(line.dailyWage).toBeCloseTo(10_000 / MONTHLY_WORK_DAYS_SIX_DAY_WEEK, 2);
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

  it('reserves an employee hired during the year for the months worked', async () => {
    const schedule = await buildVacationReserveSchedule(
      makeInjector({
        employees: [{ business_id: 'employee', start_work_date: '2024-07-15' }],
        salaries: year('employee', 2024).slice(6),
      }),
      2024,
    );
    expect(schedule.lines[0].days).toBeCloseTo(6, 2);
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

  it('names the employee by id when the last salary record has no valid amount', async () => {
    const salaries = year('employee', 2024);
    salaries[11].base_salary = '0';
    const error = await calculateVacationReserveAmount(makeInjector({ salaries }), 2024).catch(
      (e: unknown) => e,
    );
    expect((error as GraphQLError).message).toContain(
      'employee employee: the salary record of 2024-12 has no valid salary amount',
    );
  });
});

describe('fullTimeDailyWage', () => {
  it('scales part-time pay back to a full-time day', () => {
    expect(
      fullTimeDailyWage(
        {
          job_percentage: '50',
          hours: null,
          hourly_rate: null,
          base_salary: '5000',
          global_additional_hours: '1000',
        },
        5,
      )?.dailyWage,
    ).toBeCloseTo(12_000 / AVERAGE_MONTHLY_WORK_DAYS, 4);
  });

  it('has no wage without an amount', () => {
    expect(
      fullTimeDailyWage(
        {
          job_percentage: '0',
          hours: '10',
          hourly_rate: null,
          base_salary: null,
          global_additional_hours: null,
        },
        5,
      ),
    ).toBeNull();
  });
});
