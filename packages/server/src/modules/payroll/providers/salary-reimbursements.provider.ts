import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteSalaryReimbursementQuery,
  IGetOpenEmployeeExpensesQuery,
  IGetOpenEmployeeExpensesResult,
  IGetSalaryReimbursementsByReimbursedChargeIdsQuery,
  IGetSalaryReimbursementsBySalaryChargeIdsQuery,
  IGetSalaryReimbursementsBySalaryChargeIdsResult,
  IReplaceChargeOfSalaryReimbursementsQuery,
  IUpsertSalaryReimbursementQuery,
} from '../types.js';

export type SalaryReimbursementRow = IGetSalaryReimbursementsBySalaryChargeIdsResult;
export type OpenEmployeeExpense = IGetOpenEmployeeExpensesResult;

const getSalaryReimbursementsBySalaryChargeIds = sql<IGetSalaryReimbursementsBySalaryChargeIdsQuery>`
  SELECT *
  FROM accounter_schema.salary_reimbursements
  WHERE salary_charge_id IN $$salaryChargeIds
  ORDER BY created_at;`;

const getSalaryReimbursementsByReimbursedChargeIds = sql<IGetSalaryReimbursementsByReimbursedChargeIdsQuery>`
  SELECT *
  FROM accounter_schema.salary_reimbursements
  WHERE reimbursed_charge_id IN $$reimbursedChargeIds
  ORDER BY created_at;`;

const upsertSalaryReimbursement = sql<IUpsertSalaryReimbursementQuery>`
  INSERT INTO accounter_schema.salary_reimbursements
    (owner_id, salary_charge_id, employee_id, reimbursed_charge_id, amount)
  VALUES ($ownerId!, $salaryChargeId!, $employeeId!, $reimbursedChargeId!, $amount!)
  ON CONFLICT (salary_charge_id, employee_id, reimbursed_charge_id)
    DO UPDATE SET amount = EXCLUDED.amount
  RETURNING *;`;

const deleteSalaryReimbursement = sql<IDeleteSalaryReimbursementQuery>`
  DELETE FROM accounter_schema.salary_reimbursements
  WHERE id = $id!
  RETURNING *;`;

/**
 * Where a salary refunded both charges, their refunds become one. A refund between the two charges
 * themselves is gone: a charge cannot refund itself.
 */
const replaceChargeOfSalaryReimbursements = sql<IReplaceChargeOfSalaryReimbursementsQuery>`
  WITH moved AS (
    DELETE FROM accounter_schema.salary_reimbursements
    WHERE salary_charge_id = $replaceChargeID!
      OR reimbursed_charge_id = $replaceChargeID!
    RETURNING owner_id, employee_id, amount, created_at,
      CASE salary_charge_id
        WHEN $replaceChargeID! THEN $assertChargeID!
        ELSE salary_charge_id
      END AS salary_charge_id,
      CASE reimbursed_charge_id
        WHEN $replaceChargeID! THEN $assertChargeID!
        ELSE reimbursed_charge_id
      END AS reimbursed_charge_id
  )
  INSERT INTO accounter_schema.salary_reimbursements AS existing
    (owner_id, salary_charge_id, employee_id, reimbursed_charge_id, amount, created_at)
  SELECT owner_id, salary_charge_id, employee_id, reimbursed_charge_id, SUM(amount), MIN(created_at)
  FROM moved
  WHERE salary_charge_id <> reimbursed_charge_id
  GROUP BY owner_id, salary_charge_id, employee_id, reimbursed_charge_id
  ON CONFLICT (salary_charge_id, employee_id, reimbursed_charge_id)
    DO UPDATE SET amount = existing.amount + EXCLUDED.amount
  RETURNING id;`;

/**
 * What each employee is still owed by the business's charges that are not salary charges: per
 * charge, the employee's credits less debits in its stored ledger, less what salary charges
 * already refunded of it. Only what is owed (positive) is returned.
 */
const getOpenEmployeeExpenses = sql<IGetOpenEmployeeExpensesQuery>`
  WITH entries AS (
    SELECT lr.charge_id, lr.credit_entity1 AS entity_id, lr.credit_local_amount1 AS amount
    FROM accounter_schema.ledger_records lr
    WHERE lr.owner_id = $ownerId! AND lr.credit_entity1 IN $$employeeIds
    UNION ALL
    SELECT lr.charge_id, lr.credit_entity2, lr.credit_local_amount2
    FROM accounter_schema.ledger_records lr
    WHERE lr.owner_id = $ownerId! AND lr.credit_entity2 IN $$employeeIds
    UNION ALL
    SELECT lr.charge_id, lr.debit_entity1, -lr.debit_local_amount1
    FROM accounter_schema.ledger_records lr
    WHERE lr.owner_id = $ownerId! AND lr.debit_entity1 IN $$employeeIds
    UNION ALL
    SELECT lr.charge_id, lr.debit_entity2, -lr.debit_local_amount2
    FROM accounter_schema.ledger_records lr
    WHERE lr.owner_id = $ownerId! AND lr.debit_entity2 IN $$employeeIds
  ),
  owed AS (
    SELECT e.charge_id, e.entity_id AS employee_id, SUM(COALESCE(e.amount, 0)) AS owed
    FROM entries e
    JOIN accounter_schema.charges c ON c.id = e.charge_id
    WHERE c.type IS DISTINCT FROM 'PAYROLL'
    GROUP BY e.charge_id, e.entity_id
  ),
  refunded AS (
    SELECT reimbursed_charge_id AS charge_id, employee_id, SUM(amount) AS refunded
    FROM accounter_schema.salary_reimbursements
    WHERE owner_id = $ownerId!
    GROUP BY reimbursed_charge_id, employee_id
  )
  SELECT o.charge_id,
    o.employee_id,
    o.owed::float8 AS owed,
    (o.owed - COALESCE(r.refunded, 0))::float8 AS open_amount,
    c.user_description,
    (SELECT MIN(lr.invoice_date) FROM accounter_schema.ledger_records lr
      WHERE lr.charge_id = o.charge_id) AS date
  FROM owed o
  JOIN accounter_schema.charges c ON c.id = o.charge_id
  LEFT JOIN refunded r ON r.charge_id = o.charge_id AND r.employee_id = o.employee_id
  WHERE o.owed - COALESCE(r.refunded, 0) > 0.005
  ORDER BY date, o.charge_id;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class SalaryReimbursementsProvider {
  constructor(private db: TenantAwareDBClient) {}

  private bySalaryCharge = new DataLoader(async (salaryChargeIds: readonly string[]) => {
    const rows = await getSalaryReimbursementsBySalaryChargeIds.run({ salaryChargeIds }, this.db);
    return filterByKeys(salaryChargeIds, rows, row => row.salary_charge_id);
  });

  private byReimbursedCharge = new DataLoader(async (reimbursedChargeIds: readonly string[]) => {
    const rows = await getSalaryReimbursementsByReimbursedChargeIds.run(
      { reimbursedChargeIds },
      this.db,
    );
    return filterByKeys(reimbursedChargeIds, rows, row => row.reimbursed_charge_id);
  });

  /** the refunds a salary charge carried */
  public getBySalaryChargeId(salaryChargeId: string): Promise<SalaryReimbursementRow[]> {
    return this.bySalaryCharge.load(salaryChargeId);
  }

  /** the salary charges that refunded an expense charge */
  public getByReimbursedChargeId(reimbursedChargeId: string): Promise<SalaryReimbursementRow[]> {
    return this.byReimbursedCharge.load(reimbursedChargeId);
  }

  /** Whether a salary refunded an employee any of what they paid on a charge, as it is now. */
  public async isRefunded(
    { chargeId, employeeId }: { chargeId: string; employeeId: string },
    client: PoolClient,
  ): Promise<boolean> {
    const refunds = await getSalaryReimbursementsByReimbursedChargeIds.run(
      { reimbursedChargeIds: [chargeId] },
      client,
    );
    return refunds.some(refund => refund.employee_id === employeeId);
  }

  public async upsert(
    params: {
      ownerId: string;
      salaryChargeId: string;
      employeeId: string;
      reimbursedChargeId: string;
      amount: number;
    },
    client?: PoolClient,
  ): Promise<SalaryReimbursementRow> {
    const [row] = await upsertSalaryReimbursement.run(params, client ?? this.db);
    this.clearCache();
    return row;
  }

  public async delete(id: string): Promise<SalaryReimbursementRow | undefined> {
    const [row] = await deleteSalaryReimbursement.run({ id }, this.db);
    this.clearCache();
    return row;
  }

  /** Follows a charge that was merged into another, which would take its refunds away with it. */
  public async replaceCharge(
    params: { assertChargeID: string; replaceChargeID: string },
    client?: PoolClient,
  ): Promise<void> {
    await replaceChargeOfSalaryReimbursements.run(params, client ?? this.db);
    this.clearCache();
  }

  /** what the employees are still owed by expense charges, per charge */
  public async getOpenEmployeeExpenses(
    ownerId: string,
    employeeIds: readonly string[],
  ): Promise<OpenEmployeeExpense[]> {
    if (!employeeIds.length) {
      return [];
    }
    return getOpenEmployeeExpenses.run({ ownerId, employeeIds }, this.db);
  }

  public clearCache() {
    this.bySalaryCharge.clearAll();
    this.byReimbursedCharge.clearAll();
  }
}
