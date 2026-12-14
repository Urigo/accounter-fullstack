import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import {
  shareholderSalaryTotals,
  type ShareholderSalaryTotals,
} from '../helpers/shareholder-salaries.helper.js';

interface OwnerYearKey {
  ownerId: string;
  year: number;
}

/**
 * The salaries an owner paid in a tax year, by employee business ID, split as form 1214 section ד
 * reports them (`shareholderSalaryTotals`). Read from the owner's payroll (salary records whose
 * employer is the owner) once per operation, for the report and the shareholder fields alike.
 */
@Injectable({
  scope: Scope.Operation,
})
export class ShareholderSalariesProvider {
  constructor(private salariesProvider: SalariesProvider) {}

  private async batchTotalsByOwnerAndYear(keys: readonly OwnerYearKey[]) {
    return Promise.all(
      keys.map(async ({ ownerId, year }) =>
        shareholderSalaryTotals(
          await this.salariesProvider.getSalaryRecordsByEmployerAndYears(ownerId, [year]),
          year,
        ),
      ),
    );
  }

  /** Salary totals by employee business ID; load with `{ ownerId, year }`. */
  public totalsByOwnerAndYearLoader = new DataLoader<
    OwnerYearKey,
    Map<string, ShareholderSalaryTotals>,
    string
  >(keys => this.batchTotalsByOwnerAndYear(keys), {
    cacheKeyFn: ({ ownerId, year }) => `${ownerId}:${year}`,
  });
}
