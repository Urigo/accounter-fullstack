import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteEmployeeLeaveBalanceQuery,
  IGetLeaveBalancesByEmployeeIdsQuery,
  IGetLeaveBalancesByEmployeeIdsResult,
  IGetLeaveBalancesByOwnerQuery,
  IUpsertEmployeeLeaveBalanceParams,
  IUpsertEmployeeLeaveBalanceQuery,
} from '../types.js';

const getLeaveBalancesByOwner = sql<IGetLeaveBalancesByOwnerQuery>`
  SELECT *
  FROM accounter_schema.employee_leave_balances
  WHERE owner_id = $ownerId!
  ORDER BY employee_id, as_of_month;
`;

const getLeaveBalancesByEmployeeIds = sql<IGetLeaveBalancesByEmployeeIdsQuery>`
  SELECT *
  FROM accounter_schema.employee_leave_balances
  WHERE owner_id = $ownerId!
    AND employee_id IN $$employeeIds
  ORDER BY employee_id, as_of_month;
`;

const upsertEmployeeLeaveBalance = sql<IUpsertEmployeeLeaveBalanceQuery>`
  INSERT INTO accounter_schema.employee_leave_balances (
    owner_id, employee_id, as_of_month, vacation_days, sickness_days, note, created_by
  ) VALUES (
    $ownerId!, $employeeId!, $asOfMonth!, $vacationDays, $sicknessDays, $note, $createdBy
  )
  ON CONFLICT (employee_id, as_of_month) DO UPDATE SET
    vacation_days = CASE WHEN $keepVacationDays!::boolean
      THEN employee_leave_balances.vacation_days ELSE excluded.vacation_days END,
    sickness_days = CASE WHEN $keepSicknessDays!::boolean
      THEN employee_leave_balances.sickness_days ELSE excluded.sickness_days END,
    note = CASE WHEN $keepNote!::boolean
      THEN employee_leave_balances.note ELSE excluded.note END
  RETURNING *;
`;

const deleteEmployeeLeaveBalance = sql<IDeleteEmployeeLeaveBalanceQuery>`
  DELETE FROM accounter_schema.employee_leave_balances
  WHERE owner_id = $ownerId!
    AND employee_id = $employeeId!
    AND as_of_month = $asOfMonth!
  RETURNING *;
`;

/**
 * Opening (or corrected) vacation and sick day balances of employees, at the end of a month
 * (`employee_leave_balances`). The leave-balance walk starts from the latest of them.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class LeaveBalancesProvider {
  constructor(private db: TenantAwareDBClient) {}

  /** Every opening balance of the owner's employees, by month. */
  public getLeaveBalancesByOwner(ownerId: string) {
    return getLeaveBalancesByOwner.run({ ownerId }, this.db);
  }

  private loaders = new Map<string, DataLoader<string, IGetLeaveBalancesByEmployeeIdsResult[]>>();

  /** Opening balances of one employee, by month; load by employee id, within `ownerId`. */
  public leaveBalancesByEmployeeLoader(ownerId: string) {
    let loader = this.loaders.get(ownerId);
    if (!loader) {
      loader = new DataLoader(async (employeeIds: readonly string[]) => {
        const rows = await getLeaveBalancesByEmployeeIds.run(
          { ownerId, employeeIds: [...employeeIds] },
          this.db,
        );
        return employeeIds.map(id => rows.filter(row => row.employee_id === id));
      });
      this.loaders.set(ownerId, loader);
    }
    return loader;
  }

  public async upsertLeaveBalance(params: IUpsertEmployeeLeaveBalanceParams) {
    this.clearCache();
    const [row] = await upsertEmployeeLeaveBalance.run(params, this.db);
    return row;
  }

  public async deleteLeaveBalance(params: {
    ownerId: string;
    employeeId: string;
    asOfMonth: string;
  }) {
    this.clearCache();
    const rows = await deleteEmployeeLeaveBalance.run(params, this.db);
    return rows.length > 0;
  }

  public clearCache() {
    for (const loader of this.loaders.values()) {
      loader.clearAll();
    }
  }
}
