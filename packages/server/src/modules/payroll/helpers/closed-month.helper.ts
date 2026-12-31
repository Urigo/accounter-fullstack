import type { Injector } from 'graphql-modules';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import { PayrollRunsProvider } from '../providers/payroll-runs.provider.js';
import type { YearMonth } from './month.helper.js';

/**
 * Tells of each worker whether the month is closed for them: its payroll is finalized, or the
 * worker has a salary record for it.
 */
export async function monthClosedFor(
  injector: Injector,
  ownerId: string,
  month: YearMonth,
): Promise<(workerId: string) => boolean> {
  const run = await injector.get(PayrollRunsProvider).getPayrollRunByMonth(ownerId, month);
  if (run?.status === 'FINALIZED') {
    return () => true;
  }
  const records = await injector
    .get(SalariesProvider)
    .getSalaryRecordsByMonthLoader.load({ ownerId, month });
  const paid = new Set(records.map(record => record.employee_id));
  return workerId => paid.has(workerId);
}
