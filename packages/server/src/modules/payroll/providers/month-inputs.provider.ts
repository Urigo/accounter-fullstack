import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IApproveMonthInputsQuery,
  IConfirmOwnMonthInputsQuery,
  IGetMonthInputsByMonthQuery,
  IGetMonthInputsByWorkerIdsQuery,
  IGetMonthInputsByWorkerIdsResult,
  ISubmitOwnMonthInputsParams,
  ISubmitOwnMonthInputsQuery,
  IUpsertMonthInputsParams,
  IUpsertMonthInputsQuery,
} from '../types.js';

const getMonthInputsByMonth = sql<IGetMonthInputsByMonthQuery>`
  SELECT *
  FROM accounter_schema.payroll_month_inputs
  WHERE owner_id = $ownerId!
    AND month = $month!;`;

const getMonthInputsByWorkerIds = sql<IGetMonthInputsByWorkerIdsQuery>`
  SELECT *
  FROM accounter_schema.payroll_month_inputs
  WHERE employee_id IN $$workerIds
    AND owner_id = $ownerId
  ORDER BY month DESC;`;

/** The owner's entry: stored as approved. */
const upsertMonthInputs = sql<IUpsertMonthInputsQuery>`
  INSERT INTO accounter_schema.payroll_month_inputs (
    owner_id, employee_id, month, status, work_days, work_hours, vacation_days, sick_days,
    reserve_days, pay_items, benefit_values, other_employer_salary, other_employer_tax,
    reserve_duty_pay, owner_note, approved_by, approved_at, created_by
  )
  VALUES (
    $ownerId!, $workerId!, $month!, 'APPROVED', $workDays, $workHours, $vacationDays!, $sickDays!,
    $reserveDays!, $payItems!::jsonb, $benefitValues!::jsonb, $otherEmployerSalary,
    $otherEmployerTax, $reserveDutyPay, $ownerNote, $userId, now(), $userId
  )
  ON CONFLICT (employee_id, month) DO UPDATE SET
    status = 'APPROVED',
    work_days = excluded.work_days,
    work_hours = excluded.work_hours,
    vacation_days = excluded.vacation_days,
    sick_days = excluded.sick_days,
    reserve_days = excluded.reserve_days,
    pay_items = excluded.pay_items,
    benefit_values = excluded.benefit_values,
    other_employer_salary = excluded.other_employer_salary,
    other_employer_tax = excluded.other_employer_tax,
    reserve_duty_pay = excluded.reserve_duty_pay,
    owner_note = excluded.owner_note,
    approved_by = excluded.approved_by,
    approved_at = excluded.approved_at
  RETURNING *;`;

/**
 * An employee's own report of the days that the owner approved already, none included: it is noted,
 * and the approval stays.
 */
const confirmOwnMonthInputs = sql<IConfirmOwnMonthInputsQuery>`
  UPDATE accounter_schema.payroll_month_inputs
  SET submitted_by = $userId!, submitted_at = now()
  WHERE owner_id = $ownerId!
    AND employee_id = $workerId!
    AND month = $month!
    AND status = 'APPROVED'
    AND vacation_days = $vacationDays!
    AND sick_days = $sickDays!
    AND reserve_days = $reserveDays!
    AND employee_note IS NOT DISTINCT FROM $note
  RETURNING *;`;

/**
 * An employee's own days. Touches only the day counts and the note, so pay items the owner
 * entered stay; the row goes back to SUBMITTED for the owner to approve. Without `reported` the
 * employee took back the days they had logged and has not said yet that there were none, so nothing
 * is noted as their report.
 */
const submitOwnMonthInputs = sql<ISubmitOwnMonthInputsQuery>`
  INSERT INTO accounter_schema.payroll_month_inputs (
    owner_id, employee_id, month, status, vacation_days, sick_days, reserve_days, employee_note,
    submitted_by, submitted_at, created_by
  )
  VALUES (
    $ownerId!, $workerId!, $month!, 'SUBMITTED', $vacationDays!, $sickDays!, $reserveDays!,
    $note, CASE WHEN $reported! THEN $userId!::uuid END, CASE WHEN $reported! THEN now() END,
    $userId!
  )
  ON CONFLICT (employee_id, month) DO UPDATE SET
    status = 'SUBMITTED',
    vacation_days = excluded.vacation_days,
    sick_days = excluded.sick_days,
    reserve_days = excluded.reserve_days,
    employee_note = excluded.employee_note,
    submitted_by = excluded.submitted_by,
    submitted_at = excluded.submitted_at,
    approved_by = NULL,
    approved_at = NULL
  WHERE payroll_month_inputs.owner_id = $ownerId!
  RETURNING *;`;

const approveMonthInputs = sql<IApproveMonthInputsQuery>`
  UPDATE accounter_schema.payroll_month_inputs
  SET status = 'APPROVED', approved_by = $userId, approved_at = now()
  WHERE owner_id = $ownerId!
    AND month = $month!
    AND status = 'SUBMITTED'
    AND ($allWorkers! OR employee_id = ANY($workerIds!::uuid[]))
  RETURNING *;`;

export type MonthInputsRow = IGetMonthInputsByWorkerIdsResult;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class MonthInputsProvider {
  constructor(private db: TenantAwareDBClient) {}

  public getMonthInputsByMonth(ownerId: string, month: string) {
    return getMonthInputsByMonth.run({ ownerId, month }, this.db);
  }

  private loaders = new Map<string, DataLoader<string, MonthInputsRow[]>>();

  /** A worker's month inputs, newest month first. */
  public inputsByWorkerLoader(ownerId: string) {
    let loader = this.loaders.get(ownerId);
    if (!loader) {
      loader = new DataLoader(async (workerIds: readonly string[]) => {
        const rows = await getMonthInputsByWorkerIds.run({ workerIds, ownerId }, this.db);
        return filterByKeys(workerIds, rows, row => row.employee_id);
      });
      this.loaders.set(ownerId, loader);
    }
    return loader;
  }

  public async upsertMonthInputs(params: IUpsertMonthInputsParams) {
    const [row] = await upsertMonthInputs.run(params, this.db);
    this.clearCache();
    return row;
  }

  /**
   * Callers must first check that `workerId` is the caller's own worker
   * (`assertCanSubmitOwnInputs`); the query itself only pins the owner.
   */
  public async submitOwnMonthInputs(params: ISubmitOwnMonthInputsParams) {
    const [confirmed] = params.reported ? await confirmOwnMonthInputs.run(params, this.db) : [];
    const [row] = confirmed ? [confirmed] : await submitOwnMonthInputs.run(params, this.db);
    this.clearCache();
    return row;
  }

  public async approveMonthInputs(
    ownerId: string,
    month: string,
    workerIds: readonly string[] | null,
    userId: string | null,
  ) {
    const rows = await approveMonthInputs.run(
      {
        ownerId,
        month,
        userId,
        allWorkers: workerIds === null,
        workerIds: workerIds ? [...workerIds] : [],
      },
      this.db,
    );
    this.clearCache();
    return rows;
  }

  public clearCache() {
    for (const loader of this.loaders.values()) {
      loader.clearAll();
    }
  }
}
