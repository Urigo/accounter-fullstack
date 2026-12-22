import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import type { OptionalOwnerId } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { salaryMonthYear } from '../helpers/employer-cost.helper.js';
import {
  finalizedMonthsError,
  findFinalizedMonths,
} from '../helpers/finalized-month-lock.helper.js';
import type {
  IGetAllSalaryRecordsQuery,
  IGetAllSalaryRecordsResult,
  IGetPayrollRunStatusesForMonthsQuery,
  IGetSalaryRecordsByChargeIdsQuery,
  IGetSalaryRecordsByDatesParams,
  IGetSalaryRecordsByDatesQuery,
  IGetSalaryRecordsByDatesResult,
  IGetSalaryRecordsByEmployerAndYearsQuery,
  IInsertSalaryRecordsParams,
  IInsertSalaryRecordsQuery,
  IUpdateSalaryRecordParams,
  IUpdateSalaryRecordQuery,
  stringArray,
} from '../types.js';

type SalaryMonthKey = { ownerId: string; month: string };

const getAllSalaryRecords = sql<IGetAllSalaryRecordsQuery>`
    SELECT *
    FROM accounter_schema.salaries;`;

const getSalaryRecordsByDates = sql<IGetSalaryRecordsByDatesQuery>`
    SELECT *
    FROM accounter_schema.salaries
    WHERE owner_id = $ownerId!
      AND month >= $fromDate
      AND month <= $toDate;`;

const getSalaryRecordsByChargeIds = sql<IGetSalaryRecordsByChargeIdsQuery>`
  SELECT *
  FROM accounter_schema.salaries
  WHERE $chargeIds && ARRAY[charge_id];
`;

// The months are a yyyy-MM range, like getSalaryRecordsByDates, so the primary key on
// (month, employee_id) can serve it. Filtering on employer and owner as well as on RLS keeps the
// result to one business when the session can see several.
//
// The employees record is a LEFT JOIN: a salary row without one (legacy imports) stays visible, with
// a null employment_type, and the caller decides what to do with it. The upper bound is exclusive
// (the January after the last year), so a `yyyy-12-dd` month is not dropped.
const getSalaryRecordsByEmployerAndYears = sql<IGetSalaryRecordsByEmployerAndYearsQuery>`
  SELECT s.*,
    e.employment_type,
    e.controlling_shareholder,
    e.rnd_employee
  FROM accounter_schema.salaries s
  LEFT JOIN accounter_schema.employees e
    ON e.business_id = s.employee_id
    AND e.owner_id = s.owner_id
  WHERE s.employer = $employerId!
    AND s.owner_id = $ownerId!
    AND s.month >= $fromMonth!
    AND s.month < $beforeMonth!
  ORDER BY s.month, s.employee_id;
`;
// FOR SHARE keeps finalizePayrollRun, which locks the run row FOR UPDATE, from finalizing the
// month between this check and the write that follows it in the same transaction.
const getPayrollRunStatusesForMonths = sql<IGetPayrollRunStatusesForMonthsQuery>`
  SELECT month, status
  FROM accounter_schema.payroll_runs
  WHERE owner_id = $ownerId!
    AND month IN $$months
  FOR SHARE;`;

const insertSalaryRecords = sql<IInsertSalaryRecordsQuery>`
  INSERT INTO accounter_schema.salaries (
    owner_id,
    source,
    vacation_days_accrued,
    vacation_days_taken,
    vacation_days_redeemed,
    sickness_days_accrued,
    sickness_days_taken,
    base_salary,
    bonus,
    charge_id,
    compensations_employer_amount,
    compensations_employer_percentage,
    direct_payment_amount,
    employee,
    employee_id,
    employer,
    gift,
    global_additional_hours,
    health_payment_amount,
    hourly_rate,
    hours,
    job_percentage,
    month,
    pension_employee_amount,
    pension_employee_percentage,
    pension_employer_amount,
    pension_employer_percentage,
    pension_fund_id,
    recovery,
    reserve_duty_pay,
    sickness_days_balance,
    social_security_amount_employee,
    social_security_amount_employer,
    tax_amount,
    training_fund_employee_amount,
    training_fund_employee_percentage,
    training_fund_employer_amount,
    training_fund_employer_percentage,
    training_fund_id,
    travel_and_subsistence,
    vacation_days_balance,
    vacation_takeout,
    voluntary_deductions,
    work_days,
    zkufot)
  VALUES $$salaryRecords(
    ownerId!,
    source,
    vacationDaysAccrued,
    vacationDaysTaken,
    vacationDaysRedeemed,
    sicknessDaysAccrued,
    sicknessDaysTaken,
    baseSalary,
    bonus,
    chargeId,
    compensationsEmployerAmount,
    compensationsEmployerPercentage,
    directPaymentAmount!,
    employee,
    employeeId!,
    employer!,
    gift,
    globalAdditionalHours,
    healthPaymentAmount,
    hourlyRate,
    hours,
    jobPercentage,
    month!,
    pensionEmployeeAmount,
    pensionEmployeePercentage,
    pensionEmployerAmount,
    pensionEmployerPercentage,
    pensionFundId,
    recovery,
    reserveDutyPay,
    sicknessDaysBalance,
    socialSecurityAmountEmployee,
    socialSecurityAmountEmployer,
    taxAmount,
    trainingFundEmployeeAmount,
    trainingFundEmployeePercentage,
    trainingFundEmployerAmount,
    trainingFundEmployerPercentage,
    trainingFundId,
    travelAndSubsistence,
    vacationDaysBalance,
    vacationTakeout,
    voluntaryDeductions,
    workDays,
    zkufot)
  RETURNING *;
`;

const updateSalaryRecord = sql<IUpdateSalaryRecordQuery>`
  UPDATE accounter_schema.salaries
  SET
    vacation_days_accrued = COALESCE(
      $vacationDaysAccrued,
      vacation_days_accrued
    ),
    vacation_days_taken = COALESCE(
      $vacationDaysTaken,
      vacation_days_taken
    ),
    vacation_days_redeemed = COALESCE(
      $vacationDaysRedeemed,
      vacation_days_redeemed
    ),
    sickness_days_accrued = COALESCE(
      $sicknessDaysAccrued,
      sickness_days_accrued
    ),
    sickness_days_taken = COALESCE(
      $sicknessDaysTaken,
      sickness_days_taken
    ),
    source = COALESCE(
      source,
      $source
    ),
    base_salary = COALESCE(
      $baseSalary,
      base_salary
    ),
    bonus = COALESCE(
      $bonus,
      bonus
    ),
    charge_id = COALESCE(
      $chargeId,
      charge_id
    ),
    compensations_employer_amount = COALESCE(
      $compensationsEmployerAmount,
      compensations_employer_amount
    ),
    compensations_employer_percentage = COALESCE(
      $compensationsEmployerPercentage,
      compensations_employer_percentage
    ),
    direct_payment_amount = COALESCE(
      $directPaymentAmount,
      direct_payment_amount
    ),
    employer = COALESCE(
      $employer,
      employer
    ),
    gift = COALESCE(
      $gift,
      gift
    ),
    global_additional_hours = COALESCE(
      $globalAdditionalHours,
      global_additional_hours
    ),
    health_payment_amount = COALESCE(
      $healthPaymentAmount,
      health_payment_amount
    ),
    hourly_rate = COALESCE(
      $hourlyRate,
      hourly_rate
    ),
    hours = COALESCE(
      $hours,
      hours
    ),
    job_percentage = COALESCE(
      $jobPercentage,
      job_percentage
    ),
    pension_employee_amount = COALESCE(
      $pensionEmployeeAmount,
      pension_employee_amount
    ),
    pension_employee_percentage = COALESCE(
      $pensionEmployeePercentage,
      pension_employee_percentage
    ),
    pension_employer_amount = COALESCE(
      $pensionEmployerAmount,
      pension_employer_amount
    ),
    pension_employer_percentage = COALESCE(
      $pensionEmployerPercentage,
      pension_employer_percentage
    ),
    pension_fund_id = COALESCE(
      $pensionFundId,
      pension_fund_id
    ),
    recovery = COALESCE(
      $recovery,
      recovery
    ),
    sickness_days_balance = COALESCE(
      $sicknessDaysBalance,
      sickness_days_balance
    ),
    social_security_amount_employee = COALESCE(
      $socialSecurityAmountEmployee,
      social_security_amount_employee
    ),
    social_security_amount_employer = COALESCE(
      $socialSecurityAmountEmployer,
      social_security_amount_employer
    ),
    tax_amount = COALESCE(
      $taxAmount,
      tax_amount
    ),
    training_fund_employee_amount = COALESCE(
      $trainingFundEmployeeAmount,
      training_fund_employee_amount
    ),
    training_fund_employee_percentage = COALESCE(
      $trainingFundEmployeePercentage,
      training_fund_employee_percentage
    ),
    training_fund_employer_amount = COALESCE(
      $trainingFundEmployerAmount,
      training_fund_employer_amount
    ),
    training_fund_employer_percentage = COALESCE(
      $trainingFundEmployerPercentage,
      training_fund_employer_percentage
    ),
    training_fund_id = COALESCE(
      $trainingFundId,
      training_fund_id
    ),
    travel_and_subsistence = COALESCE(
      $travelAndSubsistence,
      travel_and_subsistence
    ),
    vacation_days_balance = COALESCE(
      $vacationDaysBalance,
      vacation_days_balance
    ),
    vacation_takeout = COALESCE(
      $vacationTakeout,
      vacation_takeout
    ),
    reserve_duty_pay = COALESCE(
      $reserveDutyPay,
      reserve_duty_pay
    ),
    voluntary_deductions = COALESCE(
      $voluntaryDeductions,
      voluntary_deductions
    ),
    work_days = COALESCE(
      $workDays,
      work_days
    ),
    zkufot = COALESCE(
      $zkufot,
      zkufot
    )
  WHERE month = $month AND employee_id = $employeeId
  RETURNING *;
`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class SalariesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchSalaryRecordsByMonths(keys: readonly SalaryMonthKey[]) {
    // the loader is keyed by owner and month: group by owner, and read each owner's span once
    const byOwner = new Map<string, string[]>();
    for (const { ownerId, month } of keys) {
      byOwner.set(ownerId, [...(byOwner.get(ownerId) ?? []), month]);
    }
    const recordsByOwner = new Map<string, IGetSalaryRecordsByDatesResult[]>();
    for (const [ownerId, months] of byOwner) {
      const sortedMonths = [...months].sort();
      recordsByOwner.set(
        ownerId,
        await getSalaryRecordsByDates.run(
          { ownerId, fromDate: sortedMonths[0], toDate: sortedMonths[sortedMonths.length - 1] },
          this.db,
        ),
      );
    }
    return keys.map(({ ownerId, month }) =>
      (recordsByOwner.get(ownerId) ?? []).filter(record => record.month === month),
    );
  }

  /** Salary records of one month of one owner; load with `{ ownerId, month }`. */
  public getSalaryRecordsByMonthLoader = new DataLoader(
    (keys: readonly SalaryMonthKey[]) => this.batchSalaryRecordsByMonths(keys),
    { cacheKeyFn: ({ ownerId, month }) => `${ownerId}:${month}` },
  );

  /** Salary records of `ownerId` between two months (`YYYY-MM`), inclusive. */
  public getSalaryRecordsByDates(params: IGetSalaryRecordsByDatesParams) {
    return getSalaryRecordsByDates.run(params, this.db);
  }

  private async batchGetSalaryRecordsByChargeIds(chargeIds: stringArray) {
    const salaries = await getSalaryRecordsByChargeIds.run({ chargeIds }, this.db);
    return filterByKeys(chargeIds, salaries, record => record.charge_id);
  }

  public getSalaryRecordsByChargeIdLoader = new DataLoader((chargeIds: readonly string[]) =>
    this.batchGetSalaryRecordsByChargeIds(chargeIds as stringArray),
  );

  /**
   * The salary records (one per employee-month) that `employerId` paid in the given calendar
   * years. Filters on `employer` explicitly, on top of row-level security, so a session that sees
   * several businesses still gets one employer's payroll. Not cached or batched: callers ask for
   * one employer and a handful of years.
   *
   * The query covers the range from January of the earliest year to December of the latest, and
   * years in between that were not asked for are dropped here.
   *
   * Each record carries the worker's `employment_type` and `controlling_shareholder`, from the
   * employees table; both are null when the worker has no employees record. The employer is the
   * owner (payroll and the legacy import both write `employer = owner_id`), so the same id filters
   * both columns.
   */
  public async getSalaryRecordsByEmployerAndYears(employerId: string, years: readonly number[]) {
    if (years.length === 0) {
      return [];
    }
    const requestedYears = new Set(years);
    const records = await getSalaryRecordsByEmployerAndYears.run(
      {
        employerId,
        ownerId: employerId,
        fromMonth: `${Math.min(...years)}-01`,
        beforeMonth: `${Math.max(...years) + 1}-01`,
      },
      this.db,
    );
    return records.filter(record => {
      const year = salaryMonthYear(record.month);
      return year !== undefined && requestedYears.has(year);
    });
  }

  private allSalariesCache: Promise<IGetAllSalaryRecordsResult[]> | null = null;
  public getAllSalaryRecords() {
    if (this.allSalariesCache) {
      return this.allSalariesCache;
    }
    this.allSalariesCache = getAllSalaryRecords.run(undefined, this.db);
    return this.allSalariesCache;
  }

  /**
   * Refuses (with a GraphQLError naming them) a change to salary records of months whose payroll
   * run is FINALIZED. Reads `payroll_runs` with an explicit owner filter, on `client` so it shares
   * the write's transaction and holds a share lock on the run rows until it ends.
   */
  private async assertMonthsNotFinalized(
    // pgtyped types an optional parameter as `T | null | void`
    changes: ReadonlyArray<{ ownerId: string; month: string | null | undefined | void }>,
    client: PoolClient,
  ) {
    const monthsByOwner = new Map<string, Set<string>>();
    for (const { ownerId, month } of changes) {
      if (!month) continue;
      const months = monthsByOwner.get(ownerId) ?? new Set<string>();
      months.add(month.slice(0, 7));
      monthsByOwner.set(ownerId, months);
    }
    const locked = new Set<string>();
    for (const [ownerId, months] of monthsByOwner) {
      const runs = await getPayrollRunStatusesForMonths.run(
        { ownerId, months: [...months] },
        client,
      );
      for (const month of findFinalizedMonths([...months], runs)) {
        locked.add(month);
      }
    }
    if (locked.size) {
      throw finalizedMonthsError([...locked].sort());
    }
  }

  /**
   * Early version of the check for callers that do other work before writing (the file import
   * creates a charge first). The write itself still checks, in its own transaction.
   */
  public async assertSalaryMonthsEditable(months: readonly string[]) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    await this.db.transaction(client =>
      this.assertMonthsNotFinalized(
        months.map(month => ({ ownerId, month })),
        client,
      ),
    );
  }

  /**
   * Inserts salary records, refusing months whose payroll run is finalized. Pass `client` to insert
   * inside a caller's transaction (`finalizePayrollRun` does: its run is still APPROVED at that
   * point, so the check passes, and it is marked FINALIZED only afterwards).
   */
  public async insertSalaryRecords(
    params: {
      salaryRecords: OptionalOwnerId<IInsertSalaryRecordsParams['salaryRecords'][number]>[];
    },
    client?: PoolClient,
  ) {
    this.clearCache();
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const salaryRecords = params.salaryRecords.map(record => ({
      ...record,
      ownerId: record.ownerId || ownerId,
    }));
    const write = async (scope: PoolClient) => {
      await this.assertMonthsNotFinalized(salaryRecords, scope);
      return insertSalaryRecords.run({ salaryRecords }, scope);
    };
    return client ? write(client) : this.db.transaction(write);
  }

  /** Updates a salary record, refusing a month whose payroll run is finalized. */
  public async updateSalaryRecord(params: IUpdateSalaryRecordParams) {
    this.clearCache();
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    return this.db.transaction(async client => {
      await this.assertMonthsNotFinalized([{ ownerId, month: params.month }], client);
      return updateSalaryRecord.run(params, client);
    });
  }

  public clearCache() {
    this.getSalaryRecordsByMonthLoader.clearAll();
    this.getSalaryRecordsByChargeIdLoader.clearAll();
    this.allSalariesCache = null;
  }
}
