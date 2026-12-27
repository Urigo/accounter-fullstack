import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import type { IGetSalaryRecordsByChargeIdsResult } from '../../salaries/types.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import { EmployeeFactsProvider } from '../providers/employee-facts.provider.js';
import { MonthInputsProvider } from '../providers/month-inputs.provider.js';
import { PayrollAccessProvider } from '../providers/payroll-access.provider.js';
import {
  PayrollCalculationProvider,
  type MonthCalculation,
  type MonthOfWorker,
} from '../providers/payroll-calculation.provider.js';
import {
  PayrollRunsProvider,
  payslipOfRow,
  type PayrollRunRow,
} from '../providers/payroll-runs.provider.js';
import { SalaryReimbursementsProvider } from '../providers/salary-reimbursements.provider.js';
import { PayrollWorkersProvider } from '../providers/workers.provider.js';
import {
  payslipToSalaryRecord,
  type FinalizeWorkerContext,
  type SalaryRecordFromPayslip,
} from './finalize-mapping.helper.js';
import { monthOfDate, pickEffective, previousMonth, type YearMonth } from './month.helper.js';
import {
  canFinalizePayroll,
  canReviewPayroll,
  type PayrollCaller,
} from './payroll-access.helper.js';
import { fundAccountInMonth, workerName } from './payroll-calculation.helper.js';
import type { PayslipResult } from './payroll-engine.js';
import {
  reconcileSalaryCharge,
  unpaidIncomeTax,
  type Reconciliation,
  type ReconciliationSalaryRow,
  type ReconciliationTransaction,
} from './reconciliation.helper.js';

type ChargeRow = Pick<IGetChargesByIdsResult, 'id' | 'owner_id' | 'type'>;

const numberOrNull = (value: string | number | null | undefined) =>
  value == null ? null : Number(value);

/** Per-worker data the salary records of a finalized run take from the worker's facts. */
export async function finalizeContexts(
  injector: Injector,
  ownerId: string,
  month: YearMonth,
  chargeId: string,
  workerIds: readonly string[],
): Promise<Map<string, FinalizeWorkerContext>> {
  const facts = injector.get(EmployeeFactsProvider);
  const workers = injector.get(PayrollWorkersProvider).workerByIdLoader(ownerId);
  const contexts = new Map<string, FinalizeWorkerContext>();
  await Promise.all(
    workerIds.map(async workerId => {
      const [worker, terms, funds, inputs] = await Promise.all([
        workers.load(workerId),
        facts.termsByWorkerLoader(ownerId).load(workerId),
        facts.fundAccountsByWorkerLoader(ownerId).load(workerId),
        injector.get(MonthInputsProvider).inputsByWorkerLoader(ownerId).load(workerId),
      ]);
      const term = pickEffective(terms, month);
      const pension = fundAccountInMonth(funds, 'PENSION', month);
      const training = fundAccountInMonth(funds, 'TRAINING_FUND', month);
      const monthInputs = inputs.find(row => row.month === month);
      contexts.set(workerId, {
        ownerId,
        chargeId,
        nationalId: worker?.national_id ?? null,
        jobPercentage: term ? Number(term.job_percentage) : 100,
        hours: numberOrNull(monthInputs?.work_hours ?? null),
        hourlyRate: term?.pay_basis === 'HOURLY' ? Number(term.base_salary) : null,
        pensionRates: pension?.active
          ? {
              employee: Number(pension.employee_rate),
              employer: Number(pension.employer_rate),
              severance: Number(pension.severance_rate),
            }
          : null,
        trainingFundRates: training?.active
          ? { employee: Number(training.employee_rate), employer: Number(training.employer_rate) }
          : null,
      });
    }),
  );
  return contexts;
}

/**
 * The month a salary charge pays: the month before its earliest payment that is not a bank fee
 * (salaries are paid in the month after they were earned). Null for a charge with no payments.
 */
export function payrollMonthOfTransactions(
  transactions: readonly { event_date: string | Date; is_fee?: boolean | null }[],
): YearMonth | null {
  const dates = transactions
    .filter(transaction => !transaction.is_fee)
    .map(transaction =>
      typeof transaction.event_date === 'string'
        ? transaction.event_date.slice(0, 10)
        : transaction.event_date.toISOString().slice(0, 10),
    )
    .sort();
  if (!dates.length) {
    return null;
  }
  return previousMonth(dates[0].slice(0, 7) as YearMonth);
}

/**
 * The salary charges among `chargeIds` that have no salary records, by their place in the list,
 * oldest month first. Storing the ledger of such a charge can attach the payroll of its month,
 * which is calculated from the months before it, so they are to be generated in this order and one
 * at a time.
 */
export async function salaryChargesByMonth(
  injector: Injector,
  chargeIds: readonly string[],
): Promise<number[]> {
  const months = await Promise.all(
    chargeIds.map(async chargeId => {
      try {
        const charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId);
        if (charge?.type !== 'PAYROLL') {
          return null;
        }
        const [salaryRows, transactions] = await Promise.all([
          injector.get(SalariesProvider).getSalaryRecordsByChargeIdLoader.load(chargeId),
          injector.get(TransactionsProvider).transactionsByChargeIDLoader.load(chargeId),
        ]);
        return salaryRows.length ? null : payrollMonthOfTransactions(transactions);
      } catch {
        // generating the ledger of the charge meets the same failure, and answers it
        return null;
      }
    }),
  );
  return months
    .flatMap((month, place) => (month ? [{ month, place }] : []))
    .sort((a, b) => a.month.localeCompare(b.month))
    .map(({ place }) => place);
}

const asText = (value: number | null) => (value == null ? null : String(value));

/**
 * The row a salary record is once it is stored, as `SalariesProvider` reads it (Postgres answers
 * amounts as text): to read the payroll of a charge it is not attached to yet as if it were.
 */
export function salaryRecordAsStoredRow(
  record: SalaryRecordFromPayslip,
): IGetSalaryRecordsByChargeIdsResult {
  return {
    owner_id: record.ownerId,
    charge_id: record.chargeId,
    employee_id: record.employeeId,
    employer: record.employer,
    employee: record.employee,
    month: record.month,
    direct_payment_amount: String(record.directPaymentAmount),
    base_salary: String(record.baseSalary),
    global_additional_hours: asText(record.globalAdditionalHours),
    bonus: asText(record.bonus),
    gift: asText(record.gift),
    recovery: asText(record.recovery),
    vacation_takeout: asText(record.vacationTakeout),
    reserve_duty_pay: asText(record.reserveDutyPay),
    voluntary_deductions: asText(record.voluntaryDeductions),
    travel_and_subsistence: asText(record.travelAndSubsistence),
    tax_amount: asText(record.taxAmount),
    social_security_amount_employee: asText(record.socialSecurityAmountEmployee),
    social_security_amount_employer: asText(record.socialSecurityAmountEmployer),
    health_payment_amount: asText(record.healthPaymentAmount),
    pension_employee_amount: asText(record.pensionEmployeeAmount),
    pension_employee_percentage: record.pensionEmployeePercentage,
    pension_employer_amount: asText(record.pensionEmployerAmount),
    pension_employer_percentage: record.pensionEmployerPercentage,
    compensations_employer_amount: asText(record.compensationsEmployerAmount),
    compensations_employer_percentage: record.compensationsEmployerPercentage,
    pension_fund_id: record.pensionFundId,
    training_fund_employee_amount: asText(record.trainingFundEmployeeAmount),
    training_fund_employee_percentage: record.trainingFundEmployeePercentage,
    training_fund_employer_amount: asText(record.trainingFundEmployerAmount),
    training_fund_employer_percentage: record.trainingFundEmployerPercentage,
    training_fund_id: record.trainingFundId,
    zkufot: record.zkufot,
    work_days: asText(record.workDays),
    hours: asText(record.hours),
    hourly_rate: asText(record.hourlyRate),
    job_percentage: String(record.jobPercentage),
    source: record.source,
    vacation_days_accrued: asText(record.vacationDaysAccrued),
    vacation_days_taken: asText(record.vacationDaysTaken),
    vacation_days_redeemed: asText(record.vacationDaysRedeemed),
    vacation_days_balance: asText(record.vacationDaysBalance),
    sickness_days_accrued: asText(record.sicknessDaysAccrued),
    sickness_days_taken: asText(record.sicknessDaysTaken),
    sickness_days_balance: asText(record.sicknessDaysBalance),
  };
}

/** Income tax of the month before `month` that the charges of its salary records did not pay. */
async function carriedIncomeTax(
  injector: Injector,
  ownerId: string,
  month: YearMonth,
  taxDeductionsBusinessId: string | null,
): Promise<number> {
  if (!taxDeductionsBusinessId) {
    return 0;
  }
  const previousRows = await injector
    .get(SalariesProvider)
    .getSalaryRecordsByMonthLoader.load({ ownerId, month: previousMonth(month) });
  if (!previousRows.length) {
    return 0;
  }
  const chargeIds = [
    ...new Set(previousRows.map(row => row.charge_id).filter((id): id is string => !!id)),
  ];
  const transactions = (
    await Promise.all(
      chargeIds.map(id => injector.get(TransactionsProvider).transactionsByChargeIDLoader.load(id)),
    )
  ).flat();
  return unpaidIncomeTax({ salaryRows: previousRows, transactions, taxDeductionsBusinessId });
}

/** An expense refunded to an employee with a salary, in the local currency. */
interface Refund {
  employeeId: string;
  amount: number;
}

/** The expenses a salary charge refunded with its transfers (see `salary_reimbursements`). */
async function recordedRefunds(injector: Injector, chargeId: string): Promise<Refund[]> {
  const rows = await injector.get(SalaryReimbursementsProvider).getBySalaryChargeId(chargeId);
  return rows.map(row => ({ employeeId: row.employee_id, amount: Number(row.amount) }));
}

function refundPerEmployee(refunds: readonly Refund[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const { employeeId, amount } of refunds) {
    totals.set(employeeId, Math.round(((totals.get(employeeId) ?? 0) + amount) * 100) / 100);
  }
  return totals;
}

async function reconcile(
  injector: Injector,
  ownerId: string,
  month: YearMonth | null,
  salaryRows: readonly ReconciliationSalaryRow[],
  transactions: readonly ReconciliationTransaction[],
): Promise<Reconciliation> {
  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const taxDeductionsBusinessId = adminContext.salaries.taxDeductionsBusinessId ?? null;
  return reconcileSalaryCharge({
    salaryRows,
    transactions,
    socialSecurityBusinessId: adminContext.authorities.socialSecurityBusinessId ?? null,
    taxDeductionsBusinessId,
    batchedEmployeesBusinessId: adminContext.salaries.batchedEmployeesBusinessId ?? null,
    batchedFundsBusinessId: adminContext.salaries.batchedFundsBusinessId ?? null,
    carriedIncomeTax: month
      ? await carriedIncomeTax(injector, ownerId, month, taxDeductionsBusinessId)
      : 0,
  });
}

/** The salary records of a charge against its payments. */
export async function reconcileChargePayroll(
  injector: Injector,
  charge: ChargeRow,
): Promise<Reconciliation> {
  const [salaryRows, transactions, refunds] = await Promise.all([
    injector.get(SalariesProvider).getSalaryRecordsByChargeIdLoader.load(charge.id),
    injector.get(TransactionsProvider).transactionsByChargeIDLoader.load(charge.id),
    recordedRefunds(injector, charge.id).then(refundPerEmployee),
  ]);
  const month = (salaryRows[0]?.month as YearMonth | undefined) ?? null;
  return reconcile(
    injector,
    charge.owner_id,
    month,
    salaryRows.map(row => ({ ...row, net_adjustment: refunds.get(row.employee_id) ?? 0 })),
    transactions,
  );
}

/**
 * Income tax a salary charge leaves to another charge, for an employer that pays the tax every
 * two months: the month's tax when the charge pays none (`deferred`), or the previous month's
 * unpaid tax that the charge pays with its own (`carried`). `salaryRows` are the records its
 * ledger is generated from (see `payrollForLedger`); zero when there are none.
 */
export async function incomeTaxCarryOfCharge(
  injector: Injector,
  chargeId: string,
  salaryRows: readonly IGetSalaryRecordsByChargeIdsResult[],
): Promise<{ deferred: number; carried: number }> {
  const [transactions, adminContext] = await Promise.all([
    injector.get(TransactionsProvider).transactionsByChargeIDLoader.load(chargeId),
    injector.get(AdminContextProvider).getVerifiedAdminContext(),
  ]);
  const taxDeductionsBusinessId = adminContext.salaries.taxDeductionsBusinessId ?? null;
  if (!salaryRows.length || !taxDeductionsBusinessId) {
    return { deferred: 0, carried: 0 };
  }
  const paysTax = transactions.some(
    transaction => !transaction.is_fee && transaction.business_id === taxDeductionsBusinessId,
  );
  if (!paysTax) {
    const deferred = salaryRows.reduce((sum, row) => sum + Number(row.tax_amount ?? 0), 0);
    return { deferred: Math.round(deferred * 100) / 100, carried: 0 };
  }
  const month = salaryRows[0].month as YearMonth;
  return {
    deferred: 0,
    carried: await carriedIncomeTax(
      injector,
      salaryRows[0].owner_id,
      month,
      taxDeductionsBusinessId,
    ),
  };
}

export type ChargePayrollStatus =
  /** the charge has salary records */
  | 'HAS_RECORDS'
  /** the charge has no payments to tell its month from */
  | 'NO_MONTH'
  /** the month's salary records are on another charge */
  | 'MONTH_HAS_RECORDS'
  /** the month's payroll run is finalized onto another charge */
  | 'MONTH_FINALIZED'
  /** nobody was employed in the month */
  | 'NO_WORKERS'
  /** the payslips cannot be written as salary records (a fund missing, a deduction they lack) */
  | 'CANNOT_RECORD'
  /** the payslips' year-to-date amounts leave out an earlier month of the tax year */
  | 'EARLIER_MONTH_MISSING'
  /** the payslips pay what the charge paid: they can be attached */
  | 'MATCHES'
  /** the payslips do not pay what the charge paid */
  | 'DIFFERS';

export interface ChargePayrollCalculation {
  month: YearMonth | null;
  status: ChargePayrollStatus;
  /** where the payslips come from: an approved run of the month, or a calculation */
  source: 'APPROVED_RUN' | 'CALCULATED' | null;
  reason: string | null;
  /** the payslips as salary records against the charge's payments; null when not calculated */
  reconciliation: Reconciliation | null;
  /** internal: what attaching writes */
  attach: {
    calculated: { rulesVersion: string; payslips: PayslipResult[]; totals: object } | null;
    records: SalaryRecordFromPayslip[];
    /** each worker's refund lines on the payslip, for workers with any */
    payslipRefunds: Refund[];
  } | null;
}

function noCalculation(
  month: YearMonth | null,
  status: ChargePayrollStatus,
  reason: string | null,
): ChargePayrollCalculation {
  return { month, status, source: null, reason, reconciliation: null, attach: null };
}

/**
 * Months of a payroll's workers as text. The workers are named where others on the payroll, who
 * worked in the month too, are not among them.
 */
async function describeMonths(
  injector: Injector,
  ownerId: string,
  list: readonly MonthOfWorker[],
  payroll: MonthCalculation['workerMonths'],
): Promise<string> {
  const workers = injector.get(PayrollWorkersProvider).workerByIdLoader(ownerId);
  const months = [...new Set(list.map(({ month }) => month))].sort();
  const described = await Promise.all(
    months.map(async month => {
      const listed = list.filter(item => item.month === month);
      const workedInIt = payroll.filter(({ startDate }) => monthOfDate(startDate) <= month);
      if (listed.length === workedInIt.length) {
        return month;
      }
      const rows = await Promise.all(listed.map(({ workerId }) => workers.load(workerId)));
      return `${month} (${rows.map(row => row && workerName(row)).join(', ')})`;
    }),
  );
  return described.join(', ');
}

/**
 * Why the year-to-date amounts of a month's payslips leave out an earlier month of the tax year;
 * null when they count every month the workers were employed in. `calculation` is the month as it is
 * calculated now: the payslips themselves, or the same month again for those of an approved run.
 */
async function earlierMonthMissingReason(
  injector: Injector,
  ownerId: string,
  payslips: readonly PayslipResult[],
  calculation: MonthCalculation,
): Promise<string | null> {
  const { month } = calculation;
  const onPayroll = new Set(payslips.map(payslip => payslip.workerId));
  const isOnPayroll = ({ workerId }: { workerId: string }) => onPayroll.has(workerId);
  const describe = (list: readonly MonthOfWorker[]) =>
    describeMonths(
      injector,
      ownerId,
      list.filter(isOnPayroll),
      calculation.workerMonths.filter(isOnPayroll),
    );

  const missing = await describe(calculation.missingMonths);
  if (missing) {
    return `The payroll of ${month} cannot be attached yet, because its year-to-date amounts count the earlier months of the year and there is no payslip or salary record of ${missing}. Generate the ledgers of the salary charges oldest month first, or enter the missing salary records. If the missing month is already finalized, finalize the payroll run of ${month} by hand.`;
  }
  const monthsCounted = new Map(
    calculation.payslips.map(({ workerId, ytd }) => [workerId, ytd.payslips]),
  );
  if (payslips.some(({ workerId, ytd }) => ytd.payslips < (monthsCounted.get(workerId) ?? 0))) {
    return `The approved payroll of ${month} cannot be attached, because it was calculated before an earlier month of the year was stored and its year-to-date amounts leave that month out. Calculate the payroll run again and approve it.`;
  }
  const incomplete = await describe(calculation.incompletePayslips);
  if (incomplete) {
    return `The payroll of ${month} cannot be attached, because its year-to-date amounts continue from the finalized payslips of ${incomplete}, which leave out an earlier month of the year. Check the amounts and finalize the payroll run of ${month} by hand.`;
  }
  return null;
}

/**
 * What the payroll of a salary charge's month comes to, as salary records, against what the
 * charge paid. For a charge with no salary records only; writes nothing.
 *
 * The payslips are those of the month's APPROVED run when there is one (a person approved them),
 * else a calculation from the workers' facts and the stored history.
 */
export async function calculateChargePayroll(
  injector: Injector,
  charge: ChargeRow,
): Promise<ChargePayrollCalculation> {
  const ownerId = charge.owner_id;
  const salaries = injector.get(SalariesProvider);
  const [ownRows, transactions] = await Promise.all([
    salaries.getSalaryRecordsByChargeIdLoader.load(charge.id),
    injector.get(TransactionsProvider).transactionsByChargeIDLoader.load(charge.id),
  ]);
  if (ownRows.length) {
    return noCalculation(ownRows[0].month as YearMonth, 'HAS_RECORDS', null);
  }
  const month = payrollMonthOfTransactions(transactions);
  if (!month) {
    return noCalculation(null, 'NO_MONTH', 'The charge has no payments to tell its month from');
  }
  const monthRows = await salaries.getSalaryRecordsByMonthLoader.load({ ownerId, month });
  if (monthRows.length) {
    return noCalculation(
      month,
      'MONTH_HAS_RECORDS',
      `The salary records of ${month} are on another charge`,
    );
  }

  const runs = injector.get(PayrollRunsProvider);
  const run: PayrollRunRow | null = await runs.getPayrollRunByMonth(ownerId, month);
  if (run?.status === 'FINALIZED') {
    return noCalculation(
      month,
      'MONTH_FINALIZED',
      `The payroll run of ${month} is finalized onto another charge`,
    );
  }

  const calculation = await injector.get(PayrollCalculationProvider).calculateMonth(ownerId, month);
  let { payslips } = calculation;
  let source: 'APPROVED_RUN' | 'CALCULATED' = 'CALCULATED';
  let calculated: NonNullable<ChargePayrollCalculation['attach']>['calculated'] = {
    rulesVersion: calculation.rulesVersion,
    payslips,
    totals: { totals: { ...calculation.totals }, skippedWorkers: calculation.skipped },
  };
  if (run?.status === 'APPROVED') {
    payslips = (await runs.payslipsByRunLoader(ownerId).load(run.id)).map(payslipOfRow);
    source = 'APPROVED_RUN';
    calculated = null;
  }
  if (!payslips.length) {
    return noCalculation(month, 'NO_WORKERS', `Nobody is on the payroll of ${month}`);
  }

  const contexts = await finalizeContexts(
    injector,
    ownerId,
    month,
    charge.id,
    payslips.map(payslip => payslip.workerId),
  );
  let records: SalaryRecordFromPayslip[];
  try {
    records = payslips.map(payslip =>
      payslipToSalaryRecord(payslip, contexts.get(payslip.workerId)!),
    );
  } catch (error) {
    if (error instanceof GraphQLError) {
      return { ...noCalculation(month, 'CANNOT_RECORD', error.message), source };
    }
    throw error;
  }

  // what is transferred besides the net salary: the refunds recorded on the charge, else the
  // payslip's own refund lines (the records carry the voluntary deductions themselves)
  const refunds = refundPerEmployee(await recordedRefunds(injector, charge.id));
  const adjustments = new Map(
    payslips.map(payslip => [
      payslip.workerId,
      refunds.get(payslip.workerId) ?? payslip.reimbursements ?? 0,
    ]),
  );
  const reconciliation = await reconcile(
    injector,
    ownerId,
    month,
    records.map(record => ({
      ...salaryRecordAsStoredRow(record),
      net_adjustment: adjustments.get(record.employeeId) ?? 0,
    })),
    transactions,
  );
  const missingReason = await earlierMonthMissingReason(injector, ownerId, payslips, calculation);
  if (missingReason) {
    return {
      month,
      status: 'EARLIER_MONTH_MISSING',
      source,
      reason: missingReason,
      reconciliation,
      attach: null,
    };
  }
  return {
    month,
    status: reconciliation.balanced ? 'MATCHES' : 'DIFFERS',
    source,
    reason: reconciliation.balanced
      ? null
      : `The ${source === 'APPROVED_RUN' ? 'approved' : 'calculated'} payroll of ${month} does not pay what the charge paid`,
    reconciliation,
    attach: {
      calculated,
      records,
      payslipRefunds: payslips
        .filter(payslip => (payslip.reimbursements ?? 0) > 0)
        .map(payslip => ({ employeeId: payslip.workerId, amount: payslip.reimbursements })),
    },
  };
}

/** A payroll that pays exactly what a salary charge paid. */
interface AttachablePayroll extends NonNullable<ChargePayrollCalculation['attach']> {
  month: YearMonth;
  source: ChargePayrollCalculation['source'];
}

/**
 * The payroll of a salary charge's month when it can be attached to the charge, else null.
 * `missing` says why it cannot, when its year-to-date amounts leave out an earlier month.
 */
async function attachablePayroll(
  injector: Injector,
  charge: ChargeRow,
): Promise<{
  payroll: AttachablePayroll | null;
  missing: { reason: string; paysTheCharge: boolean } | null;
}> {
  if (charge.type !== 'PAYROLL') {
    return { payroll: null, missing: null };
  }
  const { status, month, source, reason, reconciliation, attach } = await calculateChargePayroll(
    injector,
    charge,
  );
  return {
    payroll: status === 'MATCHES' && month && attach ? { month, source, ...attach } : null,
    missing:
      status === 'EARLIER_MONTH_MISSING' && reason
        ? { reason, paysTheCharge: !!reconciliation?.balanced }
        : null,
  };
}

/** Who is asking, when they act for the charge's business; null for anyone else, or for nobody. */
async function callerOfChargeBusiness(
  injector: Injector,
  charge: ChargeRow,
): Promise<PayrollCaller | null> {
  try {
    const caller = await injector.get(PayrollAccessProvider).getCaller();
    return caller.businessId === charge.owner_id ? caller : null;
  } catch {
    return null;
  }
}

export type PayrollAttachment =
  /** the payroll of the charge's month is on the charge now */
  | { outcome: 'ATTACHED' }
  /** the charge has its records, or no payroll pays exactly what it paid: it stays as it is */
  | { outcome: 'NOTHING_TO_ATTACH' }
  /**
   * the payroll pays exactly what the charge paid, but leaves out an earlier month of the year;
   * `reason` can name workers, so it is for those who may see payroll
   */
  | { outcome: 'EARLIER_MONTH_MISSING'; reason: string }
  /** the payroll of `month` is ready to be attached, but not by this caller */
  | { outcome: 'NOT_ALLOWED'; month: YearMonth };

/**
 * Gives a salary charge with no salary records the payroll of its month, when that payroll pays
 * exactly what the charge paid: finalizes the month's approved run onto the charge, or a run
 * calculated for it. Leaves the charge as it is otherwise, and when the caller may not finalize
 * payroll (`canFinalizePayroll`).
 *
 * The earlier months of the tax year come first: income tax and its credits add up over the year,
 * so a payslip carries what the months before it came to, and finalizing keeps that for good.
 *
 * Call it only for a ledger that is going to be stored. Queries generate ledgers too, and reading
 * must not close a month: they take `payrollForLedger`.
 */
export async function attachPayrollToCharge(
  injector: Injector,
  charge: ChargeRow,
): Promise<PayrollAttachment> {
  try {
    const { payroll, missing } = await attachablePayroll(injector, charge);
    if (missing?.paysTheCharge) {
      return { outcome: 'EARLIER_MONTH_MISSING', reason: missing.reason };
    }
    if (!payroll) {
      return { outcome: 'NOTHING_TO_ATTACH' };
    }
    const caller = await callerOfChargeBusiness(injector, charge);
    if (!caller || !canFinalizePayroll(caller)) {
      return { outcome: 'NOT_ALLOWED', month: payroll.month };
    }
    const refunds = await refundsToRecord(injector, charge, payroll.payslipRefunds);
    try {
      await finalizeOntoCharge(injector, charge, payroll, refunds);
    } catch (error) {
      // Another request attached the month first, or the run changed: leave the charge as it is.
      if (error instanceof GraphQLError) {
        return { outcome: 'NOTHING_TO_ATTACH' };
      }
      throw error;
    }
  } finally {
    // The ledger stands on what is stored now: what was attached here, or meanwhile by another
    // request that generated the same ledger. Read before that, the charge has no payroll. The next
    // month of the same request is calculated from this one, so its payslips are read again too.
    injector.get(SalariesProvider).clearCache();
    injector.get(SalaryReimbursementsProvider).clearCache();
    injector.get(PayrollRunsProvider).clearCache();
  }
  await degradeChargesAccountantApproval(injector, [charge.id]);
  return { outcome: 'ATTACHED' };
}

/** Writes what attaching a payroll stores, in one transaction: the run and the refunds. */
async function finalizeOntoCharge(
  injector: Injector,
  charge: ChargeRow,
  { month, source, calculated, records }: AttachablePayroll,
  refunds: ReadonlyArray<Refund & { reimbursedChargeId: string }>,
): Promise<void> {
  const byWorker = new Map(records.map(record => [record.employeeId, record]));
  await injector.get(TenantAwareDBClient).transaction(async client => {
    await injector.get(PayrollRunsProvider).finalizeAutomatically({
      ownerId: charge.owner_id,
      month,
      chargeId: charge.id,
      calculated: calculated
        ? {
            rulesVersion: calculated.rulesVersion,
            payslips: calculated.payslips,
            totals: calculated.totals as never,
          }
        : null,
      comment:
        source === 'APPROVED_RUN'
          ? `Finalized automatically onto charge ${charge.id}: the approved payslips pay what it paid`
          : `Calculated and finalized automatically onto charge ${charge.id}: the payslips pay what it paid`,
      buildSalaryRecords: payslips =>
        payslips.map(row => {
          const record = byWorker.get(row.employee_id);
          if (!record) {
            throw new GraphQLError('The payroll run changed while finalizing; try again', {
              extensions: { code: 'PAYROLL_RUN_CHANGED' },
            });
          }
          return record;
        }),
    });
    for (const refund of refunds) {
      await injector
        .get(SalaryReimbursementsProvider)
        .upsert({ ownerId: charge.owner_id, salaryChargeId: charge.id, ...refund }, client);
    }
  });
}

/**
 * The refund lines of a charge's payslips as refunds of the employees' open expenses, for an
 * employee whose open expenses come to the refund (within a shekel) and who has no refund recorded
 * on the charge yet. Anything else is left for a person to link on the charge. Writes nothing.
 */
async function refundsToRecord(
  injector: Injector,
  charge: ChargeRow,
  payslipRefunds: readonly Refund[],
): Promise<Array<Refund & { reimbursedChargeId: string }>> {
  if (!payslipRefunds.length) {
    return [];
  }
  const recorded = new Set(
    (await recordedRefunds(injector, charge.id)).map(({ employeeId }) => employeeId),
  );
  const pending = payslipRefunds.filter(({ employeeId }) => !recorded.has(employeeId));
  const open = await injector.get(SalaryReimbursementsProvider).getOpenEmployeeExpenses(
    charge.owner_id,
    pending.map(({ employeeId }) => employeeId),
  );
  return pending.flatMap(({ employeeId, amount }) => {
    const expenses = open.filter(row => row.employee_id === employeeId);
    const owed = expenses.reduce((sum, row) => sum + Number(row.open_amount), 0);
    if (!expenses.length || Math.abs(owed - amount) > 1) {
      return [];
    }
    return expenses.map(expense => ({
      employeeId,
      reimbursedChargeId: expense.charge_id!,
      amount: Math.round(Number(expense.open_amount) * 100) / 100,
    }));
  });
}

/** What the ledger of a salary charge books, besides its payments. */
export interface LedgerPayroll {
  salaryRecords: IGetSalaryRecordsByChargeIdsResult[];
  /** the expenses refunded with the salaries, per employee, in the local currency */
  refunds: Map<string, number>;
  /** why the charge has no salaries, when they would leave out an earlier month of the tax year */
  missingReason?: string;
}

/**
 * The salary records a salary charge's ledger is generated from, and the expenses refunded with
 * them. Writes nothing.
 *
 * With `calculate`, a charge with no records answers those `attachPayrollToCharge` would store, so
 * that a query shows the ledger that generating it for real gives. Only for a ledger that is read,
 * never for one that is going to be stored: that one stands on stored records. A caller who may not
 * read payroll gets no calculated salaries.
 */
export async function payrollForLedger(
  injector: Injector,
  charge: ChargeRow,
  { calculate }: { calculate: boolean },
): Promise<LedgerPayroll> {
  const [salaryRecords, refunds] = await Promise.all([
    injector.get(SalariesProvider).getSalaryRecordsByChargeIdLoader.load(charge.id),
    recordedRefunds(injector, charge.id),
  ]);
  const stored: LedgerPayroll = { salaryRecords, refunds: refundPerEmployee(refunds) };
  if (salaryRecords.length || !calculate) {
    return stored;
  }
  const caller = await callerOfChargeBusiness(injector, charge);
  if (!caller || !canReviewPayroll(caller)) {
    return stored;
  }
  const { payroll, missing } = await attachablePayroll(injector, charge);
  if (!payroll) {
    return { ...stored, missingReason: missing?.reason };
  }
  return {
    // In the order they would be stored in, by employee: the ledger adds the amounts up in it.
    salaryRecords: payroll.records
      .map(salaryRecordAsStoredRow)
      .sort((a, b) => (a.employee_id < b.employee_id ? -1 : 1)),
    refunds: refundPerEmployee([
      ...refunds,
      ...(await refundsToRecord(injector, charge, payroll.payslipRefunds)),
    ]),
  };
}
