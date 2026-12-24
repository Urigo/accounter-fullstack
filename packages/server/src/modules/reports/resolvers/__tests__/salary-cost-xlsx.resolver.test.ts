import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { EmployeesProvider } from '../../../salaries/providers/employees.provider.js';
import { SalariesProvider } from '../../../salaries/providers/salaries.provider.js';
import { readWorkbook } from '../../helpers/__tests__/read-workbook.js';
import { reportXlsxResolvers } from '../report-xlsx.resolver.js';

const salary = (employee_id: string, month: string) => ({
  employee_id,
  month,
  employee: `${employee_id} on the record`,
  job_percentage: '100.00',
  base_salary: '10000.00',
});

describe('salaryCostReportXlsx', () => {
  it('finds the employees by their salary records, also one with no employer set', async () => {
    const employees = new Map([
      ['employee-1', { business_id: 'employee-1', employer: null, start_work_date: '2024-01-01' }],
    ]);
    const providers = new Map<unknown, unknown>([
      [
        AdminContextProvider,
        {
          getVerifiedAdminContext: async () => ({ ownerId: 'owner', defaultLocalCurrency: 'ILS' }),
        },
      ],
      [
        SalariesProvider,
        {
          getSalaryRecordsByEmployerAndYears: async () => [
            salary('employee-1', '2024-01'),
            salary('employee-1', '2024-02'),
            salary('employee-2', '2024-02'),
          ],
        },
      ],
      [
        EmployeesProvider,
        { getEmployeesByIdLoader: { load: async (id: string) => employees.get(id) } },
      ],
      [
        FinancialEntitiesProvider,
        { getAllFinancialEntities: async () => [{ id: 'employee-1', name: 'Worker One' }] },
      ],
    ]);
    const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
    const resolver = reportXlsxResolvers.Query!.salaryCostReportXlsx as unknown as (
      parent: unknown,
      args: { year: number },
      context: { injector: Injector },
    ) => Promise<{ fileName: string; encodedContent: string }>;

    const file = await resolver({}, { year: 2024 }, { injector });

    expect(file.fileName).toBe('salary_cost_2024.xlsx');
    const { 'By employee': rows } = readWorkbook(Buffer.from(file.encodedContent, 'base64'));
    expect(rows.map(row => [row['Employee'], row['Start date']])).toEqual([
      // an employee with no record of their own keeps the name on the salary, and has no dates
      ['employee-2 on the record', null],
      // the serial number of 1 January 2024
      ['Worker One', 45_292],
      ['Total', null],
    ]);
  });
});
