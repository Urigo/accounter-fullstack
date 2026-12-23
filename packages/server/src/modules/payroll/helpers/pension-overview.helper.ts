import { isEmployedInMonth, monthsOfYear, type YearMonth } from './month.helper.js';
import type { PayslipResult } from './payroll-engine.js';

type Numeric = string | number | null | undefined;
const num = (value: Numeric): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const round2 = (value: number) => Math.round(value * 100) / 100;

export interface PensionSalaryRow {
  month: string;
  employee_id: string;
  pension_employee_amount: Numeric;
  pension_employer_amount: Numeric;
  compensations_employer_amount: Numeric;
  training_fund_employee_amount: Numeric;
  training_fund_employer_amount: Numeric;
  pension_fund_id: string | null;
  training_fund_id: string | null;
}

export interface PensionMonthDeposit {
  month: YearMonth;
  source: 'PAYROLL_RUN' | 'SALARY_RECORD';
  pensionFundId: string | null;
  trainingFundId: string | null;
  pensionEmployee: number;
  pensionEmployer: number;
  severance: number;
  trainingFundEmployee: number;
  trainingFundEmployer: number;
  total: number;
}

export interface PensionDepositTotals {
  pensionEmployee: number;
  pensionEmployer: number;
  severance: number;
  trainingFundEmployee: number;
  trainingFundEmployer: number;
  total: number;
}

export interface PensionWorkerOverview {
  workerId: string;
  months: PensionMonthDeposit[];
  totals: PensionDepositTotals;
  /** months the worker was employed (up to `lastClosedMonth`) with no pension deposit */
  missingMonths: YearMonth[];
}

export function emptyPensionTotals(): PensionDepositTotals {
  return {
    pensionEmployee: 0,
    pensionEmployer: 0,
    severance: 0,
    trainingFundEmployee: 0,
    trainingFundEmployer: 0,
    total: 0,
  };
}

export function addPensionTotals(
  a: PensionDepositTotals,
  b: PensionDepositTotals,
): PensionDepositTotals {
  return {
    pensionEmployee: round2(a.pensionEmployee + b.pensionEmployee),
    pensionEmployer: round2(a.pensionEmployer + b.pensionEmployer),
    severance: round2(a.severance + b.severance),
    trainingFundEmployee: round2(a.trainingFundEmployee + b.trainingFundEmployee),
    trainingFundEmployer: round2(a.trainingFundEmployer + b.trainingFundEmployer),
    total: round2(a.total + b.total),
  };
}

function deposit(
  month: YearMonth,
  source: PensionMonthDeposit['source'],
  values: Omit<PensionMonthDeposit, 'month' | 'source' | 'total'>,
): PensionMonthDeposit {
  return {
    month,
    source,
    ...values,
    total: round2(
      values.pensionEmployee +
        values.pensionEmployer +
        values.severance +
        values.trainingFundEmployee +
        values.trainingFundEmployer,
    ),
  };
}

/**
 * One worker's pension and training fund deposits in a year, month by month. A finalized payroll
 * run's payslip is the source of a month when there is one; otherwise the month's salary record
 * (imported or entered by hand).
 */
export function buildPensionOverview(params: {
  year: number;
  worker: { id: string; startDate: string; endDate: string | null; needsPension: boolean };
  salaryRows: readonly PensionSalaryRow[];
  payslips: readonly PayslipResult[];
  /** the last month whose deposits are due; later months are not reported missing */
  lastClosedMonth: YearMonth;
}): PensionWorkerOverview {
  const { year, worker } = params;
  const months: PensionMonthDeposit[] = [];
  const missingMonths: YearMonth[] = [];
  let totals = emptyPensionTotals();

  for (const month of monthsOfYear(year)) {
    const payslip = params.payslips.find(p => p.workerId === worker.id && p.month === month);
    const row = params.salaryRows.find(r => r.employee_id === worker.id && r.month === month);
    let entry: PensionMonthDeposit | null = null;
    if (payslip) {
      entry = deposit(month, 'PAYROLL_RUN', {
        pensionFundId: payslip.pensionFundId,
        trainingFundId: payslip.trainingFundId,
        pensionEmployee: round2(payslip.pensionEmployee),
        pensionEmployer: round2(payslip.pensionEmployer),
        severance: round2(payslip.severance),
        trainingFundEmployee: round2(payslip.trainingFundEmployee),
        trainingFundEmployer: round2(payslip.trainingFundEmployer),
      });
    } else if (row) {
      entry = deposit(month, 'SALARY_RECORD', {
        pensionFundId: row.pension_fund_id,
        trainingFundId: row.training_fund_id,
        pensionEmployee: round2(num(row.pension_employee_amount)),
        pensionEmployer: round2(num(row.pension_employer_amount)),
        severance: round2(num(row.compensations_employer_amount)),
        trainingFundEmployee: round2(num(row.training_fund_employee_amount)),
        trainingFundEmployer: round2(num(row.training_fund_employer_amount)),
      });
    }
    if (entry) {
      months.push(entry);
      totals = addPensionTotals(totals, entry);
    }
    const pensionDeposited =
      !!entry && entry.pensionEmployee + entry.pensionEmployer + entry.severance > 0;
    if (
      worker.needsPension &&
      month <= params.lastClosedMonth &&
      isEmployedInMonth(worker.startDate, worker.endDate, month) &&
      !pensionDeposited
    ) {
      missingMonths.push(month);
    }
  }

  return { workerId: worker.id, months, totals, missingMonths };
}
