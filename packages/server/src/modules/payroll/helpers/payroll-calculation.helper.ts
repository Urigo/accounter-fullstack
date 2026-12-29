import type {
  FundAccountRow,
  TaxProfileRow,
  TermsRow,
} from '../providers/employee-facts.provider.js';
import type { MonthInputsRow } from '../providers/month-inputs.provider.js';
import type { WorkerRow } from '../providers/workers.provider.js';
import { monthOfDate, pickEffective, yearOf, type YearMonth } from './month.helper.js';
import type {
  BenefitInKind,
  EngineFund,
  EngineTaxProfile,
  EngineWorkerMonth,
  Form102Totals,
  PayComponent,
  PayslipResult,
  TaxCoordinationCertificate,
  TaxProfileChild,
  TaxProfileDegree,
} from './payroll-engine.js';

type Numeric = string | number | null | undefined;
const num = (value: Numeric): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const numOrNull = (value: Numeric): number | null => (value == null ? null : num(value));
const round2 = (value: number) => Math.round(value * 100) / 100;

const asArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

export function workerName(worker: Pick<WorkerRow, 'first_name' | 'last_name' | 'business_name'>) {
  const personal = [worker.first_name, worker.last_name]
    .filter(part => part?.trim())
    .join(' ')
    .trim();
  return personal || worker.business_name;
}

export function toEngineFund(row: FundAccountRow | null): EngineFund | null {
  if (!row || !row.active) {
    return null;
  }
  return {
    fundId: row.fund_id,
    employeeRate: num(row.employee_rate),
    employerRate: num(row.employer_rate),
    severanceRate: num(row.severance_rate),
    disabilityRate: num(row.disability_rate),
    section14: row.section_14,
    section14Coverage: numOrNull(row.section_14_coverage),
    salaryCap: numOrNull(row.salary_cap),
  };
}

export function toEngineTaxProfile(row: TaxProfileRow | null): EngineTaxProfile | null {
  if (!row) {
    return null;
  }
  return {
    maritalStatus: row.marital_status,
    spouseHasIncome: row.spouse_has_income,
    singleParent: row.single_parent,
    soleParent: row.sole_parent,
    childMaintenancePercent: numOrNull(row.child_maintenance_percent),
    combatReserveDaysPreviousYear: row.combat_reserve_days_previous_year,
    children: asArray<TaxProfileChild>(row.children),
    disabled: row.disabled,
    newImmigrantSince: row.new_immigrant_since,
    returningResidentSince: row.returning_resident_since,
    dischargedSoldierRelease: row.discharged_soldier_release,
    militaryServiceMonths: row.military_service_months,
    degrees: asArray<TaxProfileDegree>(row.degrees),
    eligibleTown: row.eligible_town,
    eligibleTownSince: row.eligible_town_since,
    paysAlimony: row.pays_alimony,
    mainEmployer: row.main_employer,
    hasOtherIncome: row.has_other_income,
    otherIncomeKind: row.other_income_kind,
    coordinationCertificates: asArray<TaxCoordinationCertificate>(row.coordination_certificates),
    authorityCreditPoints: numOrNull(row.authority_credit_points),
  };
}

/** The fund account of a kind in force in `month`. */
export function fundAccountInMonth(
  versions: readonly FundAccountRow[],
  kind: 'PENSION' | 'TRAINING_FUND',
  month: YearMonth,
): FundAccountRow | null {
  return pickEffective(
    versions.filter(version => version.fund_kind === kind),
    month,
  );
}

/** The tax profile in force in `month`: only a profile of the month's tax year counts. */
export function taxProfileInMonth(
  versions: readonly TaxProfileRow[],
  month: YearMonth,
): TaxProfileRow | null {
  return pickEffective(
    versions.filter(version => version.tax_year === yearOf(month)),
    month,
  );
}

export type EngineInputResult =
  { ok: true; workerMonth: EngineWorkerMonth; warnings: string[] } | { ok: false; reason: string };

/** Builds the calculator's input for one worker and month from stored rows. */
export function buildEngineWorkerMonth(params: {
  month: YearMonth;
  worker: WorkerRow;
  terms: readonly TermsRow[];
  funds: readonly FundAccountRow[];
  taxProfiles: readonly TaxProfileRow[];
  inputs: MonthInputsRow | null;
}): EngineInputResult {
  const { month, worker, inputs } = params;
  const terms = pickEffective(params.terms, month);
  if (!terms) {
    return { ok: false, reason: `No employment terms in force in ${month}` };
  }
  const warnings: string[] = [];
  const taxProfile = taxProfileInMonth(params.taxProfiles, month);
  if (!taxProfile) {
    warnings.push(
      `No tax profile (Form 101) for ${yearOf(month)}: calculated without credit points beyond the basic ones`,
    );
  }
  if (inputs && inputs.status === 'SUBMITTED') {
    warnings.push('The month inputs are submitted but not approved yet');
  }
  return {
    ok: true,
    warnings,
    workerMonth: {
      workerId: worker.business_id,
      month,
      birthDate: worker.birth_date,
      gender: worker.gender,
      israelResident: worker.israel_resident ?? true,
      controllingShareholder: worker.controlling_shareholder,
      startDate: worker.start_work_date,
      endDate: worker.end_work_date,
      terms: {
        payBasis: terms.pay_basis as EngineWorkerMonth['terms']['payBasis'],
        baseSalary: num(terms.base_salary),
        jobPercentage: num(terms.job_percentage),
        workDaysPerWeek: terms.work_days_per_week,
        globalOvertimeAmount: num(terms.global_overtime_amount),
        globalOvertimePensionable: terms.global_overtime_pensionable,
        allowances: asArray<PayComponent>(terms.allowances),
        benefits: asArray<BenefitInKind>(terms.benefits),
      },
      pension: toEngineFund(fundAccountInMonth(params.funds, 'PENSION', month)),
      trainingFund: toEngineFund(fundAccountInMonth(params.funds, 'TRAINING_FUND', month)),
      taxProfile: toEngineTaxProfile(taxProfile),
      inputs: {
        workDays: numOrNull(inputs?.work_days),
        workHours: numOrNull(inputs?.work_hours),
        vacationDays: num(inputs?.vacation_days),
        sickDays: num(inputs?.sick_days),
        reserveDays: num(inputs?.reserve_days),
        payItems: asArray<PayComponent>(inputs?.pay_items),
        benefitValues: asArray<BenefitInKind>(inputs?.benefit_values),
        otherEmployerSalary: numOrNull(inputs?.other_employer_salary),
        otherEmployerTax: numOrNull(inputs?.other_employer_tax),
        reserveDutyPay: numOrNull(inputs?.reserve_duty_pay),
      },
    },
  };
}

export interface PayrollTotalsValue {
  workerCount: number;
  gross: number;
  net: number;
  netToPay: number;
  employerCost: number;
  incomeTax: number;
  nationalInsuranceEmployee: number;
  nationalInsuranceEmployer: number;
  healthInsurance: number;
  pensionEmployee: number;
  pensionEmployer: number;
  severance: number;
  trainingFundEmployee: number;
  trainingFundEmployer: number;
  form102: Form102Totals | null;
}

export function sumPayslips(
  payslips: readonly PayslipResult[],
  form102: Form102Totals | null,
): PayrollTotalsValue {
  const sum = (pick: (payslip: PayslipResult) => number) =>
    round2(payslips.reduce((total, payslip) => total + pick(payslip), 0));
  return {
    workerCount: payslips.length,
    gross: sum(p => p.gross),
    net: sum(p => p.net),
    netToPay: sum(p => p.netToPay),
    employerCost: sum(p => p.employerCost),
    incomeTax: sum(p => p.incomeTax),
    nationalInsuranceEmployee: sum(p => p.nationalInsuranceEmployee),
    nationalInsuranceEmployer: sum(p => p.nationalInsuranceEmployer),
    healthInsurance: sum(p => p.healthInsurance),
    pensionEmployee: sum(p => p.pensionEmployee),
    pensionEmployer: sum(p => p.pensionEmployer),
    severance: sum(p => p.severance),
    trainingFundEmployee: sum(p => p.trainingFundEmployee),
    trainingFundEmployer: sum(p => p.trainingFundEmployer),
    form102,
  };
}

export interface WorkerDiff {
  workerId: string;
  gross: number;
  previousGross: number | null;
  net: number;
  previousNet: number | null;
  employerCost: number;
  previousEmployerCost: number | null;
}

/** Each worker of `current` against their payslip of the previous month, when there is one. */
export function diffAgainstPrevious(
  current: readonly PayslipResult[],
  previous: readonly PayslipResult[],
): WorkerDiff[] {
  return current.map(payslip => {
    const before = previous.find(p => p.workerId === payslip.workerId) ?? null;
    return {
      workerId: payslip.workerId,
      gross: payslip.gross,
      previousGross: before?.gross ?? null,
      net: payslip.net,
      previousNet: before?.net ?? null,
      employerCost: payslip.employerCost,
      previousEmployerCost: before?.employerCost ?? null,
    };
  });
}

/** A month of a worker. */
export interface MonthOfWorker {
  workerId: string;
  month: YearMonth;
}

/** A month, and the workers on a payroll it is listed for. */
export interface WorkersOfMonth {
  month: YearMonth;
  workerIds: string[];
  /** whether they are everyone on the payroll who was employed in the month */
  allWorkers: boolean;
}

/** Months of a payroll's workers, by month: the oldest first. */
export function workersByMonth(
  list: readonly MonthOfWorker[],
  payroll: readonly Pick<EngineWorkerMonth, 'startDate'>[],
): WorkersOfMonth[] {
  return [...Map.groupBy(list, ({ month }) => month)]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, listed]) => ({
      month,
      workerIds: listed.map(({ workerId }) => workerId),
      allWorkers:
        listed.length === payroll.filter(({ startDate }) => monthOfDate(startDate) <= month).length,
    }));
}
