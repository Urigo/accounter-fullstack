import { Injectable, Scope } from 'graphql-modules';
import { EmployeesProvider } from '../../salaries/providers/employees.provider.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import {
  payrollSalariesByWorker,
  type ShareholderPayrollData,
} from '../helpers/shareholder-payroll-salary.helper.js';

/**
 * The payroll data the shareholders of form 1214 take their salaries from: the owner's workers
 * and the gross salary each was paid in a tax year. Loaded once per owner and year in an
 * operation, so every shareholder and the report build share it.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ShareholderPayrollProvider {
  constructor(
    private salariesProvider: SalariesProvider,
    private employeesProvider: EmployeesProvider,
  ) {}

  private cache = new Map<string, Promise<ShareholderPayrollData>>();

  /** The owner's workers and their gross salaries of `year` (`payrollSalariesByWorker`). */
  public getPayrollData(ownerId: string, year: number): Promise<ShareholderPayrollData> {
    const key = `${ownerId}:${year}`;
    let data = this.cache.get(key);
    if (!data) {
      data = this.loadPayrollData(ownerId, year);
      this.cache.set(key, data);
    }
    return data;
  }

  private async loadPayrollData(ownerId: string, year: number): Promise<ShareholderPayrollData> {
    const [records, employees] = await Promise.all([
      this.salariesProvider.getSalaryRecordsByEmployerAndYears(ownerId, [year]),
      this.employeesProvider.getEmployeesByEmployerLoader.load(ownerId),
    ]);
    return {
      // the loader is keyed by employer only: keep to the owner's own workers
      workers: employees.filter(employee => employee.owner_id === ownerId),
      salariesByWorker: payrollSalariesByWorker(records, year),
    };
  }

  public clearCache() {
    this.cache.clear();
  }
}
