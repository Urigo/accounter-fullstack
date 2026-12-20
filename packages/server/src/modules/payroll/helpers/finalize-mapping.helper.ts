import { GraphQLError } from 'graphql';
import type { PayslipResult } from './payroll-engine.js';

/**
 * A `salaries` row as `SalariesProvider.insertSalaryRecords` takes it. Kept as its own shape so
 * this helper stays free of the generated SQL types; the provider's parameter type accepts it.
 */
export interface SalaryRecordFromPayslip {
  ownerId: string;
  chargeId: string;
  employeeId: string;
  employer: string;
  /** free text reference; the spreadsheet import stores the national id */
  employee: string | null;
  month: string;
  directPaymentAmount: number;
  baseSalary: number;
  globalAdditionalHours: number | null;
  bonus: number | null;
  gift: number | null;
  recovery: number | null;
  vacationTakeout: number | null;
  reserveDutyPay: number | null;
  voluntaryDeductions: number | null;
  travelAndSubsistence: number | null;
  taxAmount: number | null;
  socialSecurityAmountEmployee: number | null;
  socialSecurityAmountEmployer: number | null;
  healthPaymentAmount: number | null;
  pensionEmployeeAmount: number | null;
  pensionEmployeePercentage: number | null;
  pensionEmployerAmount: number | null;
  pensionEmployerPercentage: number | null;
  compensationsEmployerAmount: number | null;
  compensationsEmployerPercentage: number | null;
  pensionFundId: string | null;
  trainingFundEmployeeAmount: number | null;
  trainingFundEmployeePercentage: number | null;
  trainingFundEmployerAmount: number | null;
  trainingFundEmployerPercentage: number | null;
  trainingFundId: string | null;
  zkufot: number | null;
  workDays: number | null;
  hours: number | null;
  hourlyRate: number | null;
  jobPercentage: number;
  source: 'PAYROLL_ENGINE';
  vacationDaysAccrued: number | null;
  vacationDaysTaken: number | null;
  vacationDaysRedeemed: number | null;
  vacationDaysBalance: number | null;
  sicknessDaysAccrued: number | null;
  sicknessDaysTaken: number | null;
  sicknessDaysBalance: number | null;
}

export interface FinalizeWorkerContext {
  ownerId: string;
  chargeId: string;
  nationalId: string | null;
  jobPercentage: number;
  hours: number | null;
  hourlyRate: number | null;
  pensionRates: { employee: number; employer: number; severance: number } | null;
  trainingFundRates: { employee: number; employer: number } | null;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const orNull = (value: number) => (value ? round2(value) : null);

/**
 * Maps a payslip to the `salaries` row the salary charge ledger
 * (`ledger/helpers/salary-charge-ledger.helper.ts`) books from.
 *
 * The ledger needs a base salary, a pension fund when there are pension or severance amounts, and
 * a training fund when there are training fund amounts; it computes the net from the components,
 * so the components must add up to the payslip's gross. Pay that has no column of its own
 * (differences, commissions, allowances) goes into the base salary. Voluntary deductions (an
 * advance repaid) are kept on the record: the transfer is the net less them. A missing fund fails here,
 * before anything is written, rather than when the ledger is generated.
 */
export function payslipToSalaryRecord(
  payslip: PayslipResult,
  context: FinalizeWorkerContext,
): SalaryRecordFromPayslip {
  const { components } = payslip;
  const pensionTotal = payslip.pensionEmployee + payslip.pensionEmployer + payslip.severance;
  if (pensionTotal > 0 && !payslip.pensionFundId) {
    throw new GraphQLError(
      `Worker ${payslip.workerId} has pension contributions in ${payslip.month} but no pension fund`,
      { extensions: { code: 'PAYROLL_FUND_MISSING' } },
    );
  }
  const trainingTotal = payslip.trainingFundEmployee + payslip.trainingFundEmployer;
  if (trainingTotal > 0 && !payslip.trainingFundId) {
    throw new GraphQLError(
      `Worker ${payslip.workerId} has training fund contributions in ${payslip.month} but no training fund`,
      { extensions: { code: 'PAYROLL_FUND_MISSING' } },
    );
  }

  const componentsTotal =
    components.base +
    components.globalOvertime +
    components.bonus +
    components.gift +
    components.recovery +
    components.vacationPayout +
    components.travel +
    components.reserveDuty +
    components.other;
  if (Math.abs(componentsTotal - payslip.gross) > 0.01) {
    throw new GraphQLError(
      `The pay components of worker ${payslip.workerId} in ${payslip.month} add up to ${round2(componentsTotal)}, not to the gross ${payslip.gross}`,
      { extensions: { code: 'PAYROLL_COMPONENTS_MISMATCH' } },
    );
  }

  // The ledger books the net as the gross less these five deductions; any other deduction would
  // leave the employee's ledger balance different from the transfer.
  const ledgerNet =
    payslip.gross -
    payslip.nationalInsuranceEmployee -
    payslip.healthInsurance -
    payslip.incomeTax -
    payslip.pensionEmployee -
    payslip.trainingFundEmployee;
  if (Math.abs(ledgerNet - payslip.net) > 0.01) {
    throw new GraphQLError(
      `The net pay of worker ${payslip.workerId} in ${payslip.month} (${payslip.net}) has deductions the salary records cannot hold; the ledger would book ${round2(ledgerNet)}`,
      { extensions: { code: 'PAYROLL_COMPONENTS_MISMATCH' } },
    );
  }

  return {
    ownerId: context.ownerId,
    chargeId: context.chargeId,
    employeeId: payslip.workerId,
    employer: context.ownerId,
    employee: context.nationalId,
    month: payslip.month,
    directPaymentAmount: round2(payslip.net),
    baseSalary: round2(components.base + components.other),
    globalAdditionalHours: orNull(components.globalOvertime),
    bonus: orNull(components.bonus),
    gift: orNull(components.gift),
    recovery: orNull(components.recovery),
    vacationTakeout: orNull(components.vacationPayout),
    reserveDutyPay: orNull(components.reserveDuty),
    voluntaryDeductions: orNull(payslip.voluntaryDeductions ?? 0),
    travelAndSubsistence: orNull(components.travel),
    taxAmount: orNull(payslip.incomeTax),
    socialSecurityAmountEmployee: orNull(payslip.nationalInsuranceEmployee),
    socialSecurityAmountEmployer: orNull(payslip.nationalInsuranceEmployer),
    healthPaymentAmount: orNull(payslip.healthInsurance),
    pensionEmployeeAmount: orNull(payslip.pensionEmployee),
    pensionEmployeePercentage: context.pensionRates?.employee ?? null,
    pensionEmployerAmount: orNull(payslip.pensionEmployer),
    pensionEmployerPercentage: context.pensionRates?.employer ?? null,
    compensationsEmployerAmount: orNull(payslip.severance),
    compensationsEmployerPercentage: context.pensionRates?.severance ?? null,
    pensionFundId: payslip.pensionFundId,
    trainingFundEmployeeAmount: orNull(payslip.trainingFundEmployee),
    trainingFundEmployeePercentage: context.trainingFundRates?.employee ?? null,
    trainingFundEmployerAmount: orNull(payslip.trainingFundEmployer),
    trainingFundEmployerPercentage: context.trainingFundRates?.employer ?? null,
    trainingFundId: payslip.trainingFundId,
    // `salaries.zkufot` is an integer column
    zkufot: payslip.imputedIncome ? Math.round(payslip.imputedIncome) : null,
    workDays: payslip.workDays,
    hours: context.hours,
    hourlyRate: context.hourlyRate,
    jobPercentage: context.jobPercentage,
    source: 'PAYROLL_ENGINE',
    vacationDaysAccrued: payslip.vacationAccrued,
    vacationDaysTaken: payslip.vacationUsed,
    // the calculator pays out vacation as an amount; it does not count redeemed days
    vacationDaysRedeemed: null,
    vacationDaysBalance: payslip.vacationBalance,
    sicknessDaysAccrued: payslip.sickAccrued,
    sicknessDaysTaken: payslip.sickUsed,
    sicknessDaysBalance: payslip.sickBalance,
  };
}
