import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { EmployeesProvider } from '../../../salaries/providers/employees.provider.js';
import { SalariesProvider } from '../../../salaries/providers/salaries.provider.js';
import { AVERAGE_MONTHLY_WORK_DAYS } from '../../../../shared/constants.js';
import { LedgerProvider } from '../../providers/ledger.provider.js';
import {
  calculateVacationReserveAmount,
  vacationDaysPerYearsOfExperience,
} from '../vacation-reserve.helper.js';

/* All names, IDs and amounts below are made up. */
const EMPLOYEE_NAME = 'Zebulon';

const DEFAULT_SALARIES = [
  // Before the employee's start date: skipped
  { employee_id: 'employee', month: '2023-01', job_percentage: '100' },
  {
    employee_id: 'employee',
    month: '2024-03',
    job_percentage: '100',
    base_salary: '10000',
    global_additional_hours: '0',
    vacation_days_balance: '2',
  },
];

function makeInjector(salaries: unknown[] = DEFAULT_SALARIES, startWorkDate = '2023-06-01') {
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
    [
      SalariesProvider,
      {
        getSalaryRecordsByDates: async () => salaries,
      },
    ],
    [
      EmployeesProvider,
      {
        getEmployeesByEmployerLoader: {
          load: async () => [
            {
              business_id: 'employee',
              first_name: EMPLOYEE_NAME,
              start_work_date: startWorkDate,
              end_work_date: null,
            },
          ],
        },
      },
    ],
    [LedgerProvider, { getLedgerRecordsByFinancialEntityIdLoader: { load: async () => [] } }],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

describe('calculateVacationReserveAmount', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs no employee names or amounts', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(method =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );

    const { vacationReserveAmount } = await calculateVacationReserveAmount(makeInjector(), 2024);

    expect(vacationReserveAmount).not.toBe(0);
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['has no salary records', []],
    [
      'has no valid salary amount',
      [{ employee_id: 'employee', month: '2024-03', job_percentage: '100', base_salary: '0' }],
    ],
  ])('names the employee by ID, not first name, when it %s', async (_, salaries) => {
    const error = await calculateVacationReserveAmount(makeInjector(salaries), 2024).catch(
      (error: unknown) => error,
    );

    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).message).toContain('employee');
    expect((error as GraphQLError).message).not.toContain(EMPLOYEE_NAME);
  });
});

describe('vacationDaysPerYearsOfExperience', () => {
  it.each([
    [0, 0],
    [-1, 0],
    [Number.NaN, 0],
    [1, 12],
    [2.5, 30],
    [5, 60],
    // 12 days a year for 5 years, then 17 a year, counted proportionally
    [5.01, 60],
    [5.1, 61.5],
    [5.4, 67],
    [5.9, 75.5],
    [6, 77],
    [8, 111],
    // 17 days a year for years 6 to 8, then 23 a year, counted proportionally
    [8.01, 111],
    [8.1, 113.5],
    [8.7, 127],
    [9, 134],
    [10, 157],
  ])('gives %s years of seniority %s vacation days', (years, days) => {
    expect(vacationDaysPerYearsOfExperience(years)).toBe(days);
  });

  it('never decreases as seniority grows', () => {
    let previous = 0;
    for (let years = 0; years <= 12; years += 0.01) {
      const days = vacationDaysPerYearsOfExperience(years);
      expect(days).toBeGreaterThanOrEqual(previous);
      previous = days;
    }
  });
});

describe('calculateVacationReserveAmount seniority', () => {
  const salaries = [
    {
      employee_id: 'employee',
      month: '2024-03',
      job_percentage: '100',
      base_salary: '10000',
      global_additional_hours: '0',
      vacation_days_balance: '2',
    },
  ];

  it.each([
    // 1979 days to 2024-12-31: 5.42 years, 60 + 0.42 * 17 = 67 days
    ['2019-08-01', 67],
    // 3105 days to 2024-12-31: 8.51 years, 111 + 0.51 * 23 = 122.5 days
    ['2016-07-01', 122.5],
  ])(
    'reserves the earned days of an employee who started on %s',
    async (startWorkDate, earnedDays) => {
      const { vacationReserveAmount } = await calculateVacationReserveAmount(
        makeInjector(salaries, startWorkDate),
        2024,
      );

      expect(vacationReserveAmount).toBe(
        Math.round((earnedDays + 2) * (10_000 / AVERAGE_MONTHLY_WORK_DAYS)),
      );
    },
  );
});
