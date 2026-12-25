import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import { EmployeeFactsProvider } from '../providers/employee-facts.provider.js';
import { MonthInputsProvider } from '../providers/month-inputs.provider.js';
import { PayrollAccessProvider } from '../providers/payroll-access.provider.js';
import { PayrollCalculationProvider } from '../providers/payroll-calculation.provider.js';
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
import { pickEffective, previousMonth, type YearMonth } from './month.helper.js';
import { canReviewPayroll } from './payroll-access.helper.js';
import { fundAccountInMonth } from './payroll-calculation.helper.js';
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

/** A salary record about to be written, in the shape the reconciliation reads. */
export function salaryRecordAsReconciliationRow(
  record: SalaryRecordFromPayslip,
): ReconciliationSalaryRow {
  return {
    employee_id: record.employeeId,
    direct_payment_amount: record.directPaymentAmount,
    tax_amount: record.taxAmount,
    social_security_amount_employee: record.socialSecurityAmountEmployee,
    social_security_amount_employer: record.socialSecurityAmountEmployer,
    health_payment_amount: record.healthPaymentAmount,
    pension_employee_amount: record.pensionEmployeeAmount,
    pension_employer_amount: record.pensionEmployerAmount,
    compensations_employer_amount: record.compensationsEmployerAmount,
    training_fund_employee_amount: record.trainingFundEmployeeAmount,
    training_fund_employer_amount: record.trainingFundEmployerAmount,
    pension_fund_id: record.pensionFundId,
    training_fund_id: record.trainingFundId,
    voluntary_deductions: record.voluntaryDeductions,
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

/**
 * The expenses a salary charge refunded with its transfers, per employee, in the local currency
 * (see `salary_reimbursements`).
 */
export async function refundsOfCharge(
  injector: Injector,
  chargeId: string,
): Promise<Map<string, number>> {
  const rows = await injector.get(SalaryReimbursementsProvider).getBySalaryChargeId(chargeId);
  const refunds = new Map<string, number>();
  for (const row of rows) {
    refunds.set(
      row.employee_id,
      Math.round(((refunds.get(row.employee_id) ?? 0) + Number(row.amount)) * 100) / 100,
    );
  }
  return refunds;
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
    refundsOfCharge(injector, charge.id),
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
 * unpaid tax that the charge pays with its own (`carried`). Zero for a charge with no records.
 */
export async function incomeTaxCarryOfCharge(
  injector: Injector,
  chargeId: string,
): Promise<{ deferred: number; carried: number }> {
  const [salaryRows, transactions, adminContext] = await Promise.all([
    injector.get(SalariesProvider).getSalaryRecordsByChargeIdLoader.load(chargeId),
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
    payslipRefunds: Array<{ employeeId: string; amount: number }>;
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

  let payslips: PayslipResult[];
  let source: 'APPROVED_RUN' | 'CALCULATED';
  let calculated: NonNullable<ChargePayrollCalculation['attach']>['calculated'] = null;
  if (run?.status === 'APPROVED') {
    payslips = (await runs.payslipsByRunLoader(ownerId).load(run.id)).map(payslipOfRow);
    source = 'APPROVED_RUN';
  } else {
    const calculation = await injector
      .get(PayrollCalculationProvider)
      .calculateMonth(ownerId, month);
    payslips = calculation.payslips;
    source = 'CALCULATED';
    calculated = {
      rulesVersion: calculation.rulesVersion,
      payslips,
      totals: { totals: { ...calculation.totals }, skippedWorkers: calculation.skipped },
    };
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
  const refunds = await refundsOfCharge(injector, charge.id);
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
      ...salaryRecordAsReconciliationRow(record),
      net_adjustment: adjustments.get(record.employeeId) ?? 0,
    })),
    transactions,
  );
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

/**
 * Gives a salary charge with no salary records the payroll of its month, when that payroll pays
 * exactly what the charge paid: finalizes the month's approved run onto the charge, or a run
 * calculated for it. Leaves the charge as it is otherwise, and when the caller may not review
 * payroll. Returns whether it attached.
 */
export async function attachPayrollToCharge(
  injector: Injector,
  charge: ChargeRow,
): Promise<boolean> {
  if (charge.type !== 'PAYROLL') {
    return false;
  }
  let caller;
  try {
    caller = await injector.get(PayrollAccessProvider).getCaller();
  } catch {
    return false;
  }
  // Attaching writes (the run, its payslips, the salary records), and it is reached from reads
  // that generate a ledger. So the check is the strict one: a read-only member, who may see
  // payroll, is not a reviewer and attaches nothing.
  if (!canReviewPayroll(caller) || caller.businessId !== charge.owner_id) {
    return false;
  }
  const result = await calculateChargePayroll(injector, charge);
  if (result.status !== 'MATCHES' || !result.attach || !result.month) {
    return false;
  }
  const { calculated, records } = result.attach;
  const byWorker = new Map(records.map(record => [record.employeeId, record]));
  try {
    await injector.get(PayrollRunsProvider).finalizeAutomatically({
      ownerId: charge.owner_id,
      month: result.month,
      chargeId: charge.id,
      calculated: calculated
        ? {
            rulesVersion: calculated.rulesVersion,
            payslips: calculated.payslips,
            totals: calculated.totals as never,
          }
        : null,
      comment:
        result.source === 'APPROVED_RUN'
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
  } catch (error) {
    // another request attached the month first, or the run changed: leave the charge as it is
    if (error instanceof GraphQLError) {
      return false;
    }
    throw error;
  }
  injector.get(SalariesProvider).clearCache();
  await linkPayslipRefunds(injector, charge, result.attach.payslipRefunds);
  await degradeChargesAccountantApproval(injector, [charge.id]);
  return true;
}

/**
 * Records the refund lines of attached payslips as refunds of the employees' open expenses, for
 * an employee whose open expenses come to the refund (within a shekel) and who has no refund
 * recorded on the charge yet. Anything else is left for a person to link on the charge.
 */
async function linkPayslipRefunds(
  injector: Injector,
  charge: ChargeRow,
  payslipRefunds: ReadonlyArray<{ employeeId: string; amount: number }>,
): Promise<void> {
  if (!payslipRefunds.length) {
    return;
  }
  const provider = injector.get(SalaryReimbursementsProvider);
  const recorded = new Set(
    (await provider.getBySalaryChargeId(charge.id)).map(row => row.employee_id),
  );
  const pending = payslipRefunds.filter(({ employeeId }) => !recorded.has(employeeId));
  const open = await provider.getOpenEmployeeExpenses(
    charge.owner_id,
    pending.map(({ employeeId }) => employeeId),
  );
  for (const { employeeId, amount } of pending) {
    const expenses = open.filter(row => row.employee_id === employeeId);
    const owed = expenses.reduce((sum, row) => sum + Number(row.open_amount), 0);
    if (!expenses.length || Math.abs(owed - amount) > 1) {
      continue;
    }
    for (const expense of expenses) {
      await provider.upsert({
        ownerId: charge.owner_id,
        salaryChargeId: charge.id,
        employeeId,
        reimbursedChargeId: expense.charge_id!,
        amount: Math.round(Number(expense.open_amount) * 100) / 100,
      });
    }
  }
}
