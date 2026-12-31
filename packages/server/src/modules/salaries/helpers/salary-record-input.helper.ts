import type { SalaryRecordEditInput, SalaryRecordInput } from '../../../__generated__/types.js';
import type { IInsertSalaryRecordsParams } from '../types.js';
import { normalizeSalaryMonth } from './salary-month.helper.js';

type LeaveInput = Pick<
  SalaryRecordEditInput,
  | 'addedVacationDays'
  | 'vacationDaysAccrued'
  | 'vacationDaysTaken'
  | 'vacationDaysRedeemed'
  | 'vacationDaysBalance'
  | 'sicknessDaysAccrued'
  | 'sicknessDaysTaken'
  | 'sicknessDaysBalance'
>;

/**
 * The vacation and sick day fields of a salary record typed by a person or an agent, checked.
 *
 * Until December 2026 `vacationDaysBalance` and `sicknessDaysBalance` were described as holding the
 * month's days used as a negative number, so a negative balance is refused, pointing to the days
 * taken fields. `addedVacationDays` is the deprecated name of `vacationDaysAccrued`.
 */
export function manualLeaveFields(input: LeaveInput) {
  if (
    input.addedVacationDays != null &&
    input.vacationDaysAccrued != null &&
    input.addedVacationDays !== input.vacationDaysAccrued
  ) {
    throw new Error(
      'addedVacationDays and vacationDaysAccrued differ: addedVacationDays is the old name of vacationDaysAccrued, give only vacationDaysAccrued',
    );
  }
  if (input.vacationDaysBalance != null && input.vacationDaysBalance < 0) {
    throw new Error(
      'vacationDaysBalance is the balance at the end of the month and cannot be negative: put the days used in the month in vacationDaysTaken',
    );
  }
  if (input.sicknessDaysBalance != null && input.sicknessDaysBalance < 0) {
    throw new Error(
      'sicknessDaysBalance is the balance at the end of the month and cannot be negative: put the days used in the month in sicknessDaysTaken',
    );
  }
  return {
    vacationDaysAccrued: input.vacationDaysAccrued ?? input.addedVacationDays ?? null,
    vacationDaysTaken: input.vacationDaysTaken ?? null,
    vacationDaysRedeemed: input.vacationDaysRedeemed ?? null,
    vacationDaysBalance: input.vacationDaysBalance ?? null,
    sicknessDaysAccrued: input.sicknessDaysAccrued ?? null,
    sicknessDaysTaken: input.sicknessDaysTaken ?? null,
    sicknessDaysBalance: input.sicknessDaysBalance ?? null,
  };
}

/**
 * The job percentage of a new record that does not give one: full time, like the column's own
 * default and the employment terms. The insert names every column, so a value left out would be
 * sent as null, which the column does not take.
 */
const DEFAULT_JOB_PERCENTAGE = 100;

/** A salary record of `insertSalaryRecords` / `insertOrUpdateSalaryRecords`, ready to insert. */
export function manualSalaryRecordToInsert(
  salaryRecord: SalaryRecordInput,
  ownerId: string,
  options: { normalizeMonth: boolean },
): IInsertSalaryRecordsParams['salaryRecords'][number] {
  return {
    ownerId,
    source: 'MANUAL',
    ...manualLeaveFields(salaryRecord),
    month:
      options.normalizeMonth && salaryRecord.month
        ? normalizeSalaryMonth(salaryRecord.month)
        : salaryRecord.month,
    employeeId: salaryRecord.employeeId,
    employer: salaryRecord.employer,
    directPaymentAmount: salaryRecord.directPaymentAmount,
    employee: salaryRecord.employee ?? null,
    baseSalary: salaryRecord.baseSalary ?? null,
    bonus: salaryRecord.bonus ?? null,
    chargeId: salaryRecord.chargeId ?? null,
    compensationsEmployerAmount: salaryRecord.compensationsEmployerAmount ?? null,
    compensationsEmployerPercentage: salaryRecord.compensationsEmployerPercentage ?? null,
    gift: salaryRecord.gift ?? null,
    globalAdditionalHours: salaryRecord.globalAdditionalHours ?? null,
    healthPaymentAmount: salaryRecord.healthPaymentAmount ?? null,
    hourlyRate: salaryRecord.hourlyRate ?? null,
    hours: salaryRecord.hours ?? null,
    jobPercentage: salaryRecord.jobPercentage ?? DEFAULT_JOB_PERCENTAGE,
    pensionEmployeeAmount: salaryRecord.pensionEmployeeAmount ?? null,
    pensionEmployeePercentage: salaryRecord.pensionEmployeePercentage ?? null,
    pensionEmployerAmount: salaryRecord.pensionEmployerAmount ?? null,
    pensionEmployerPercentage: salaryRecord.pensionEmployerPercentage ?? null,
    pensionFundId: salaryRecord.pensionFundId ?? null,
    recovery: salaryRecord.recovery ?? null,
    socialSecurityAmountEmployee: salaryRecord.socialSecurityAmountEmployee ?? null,
    socialSecurityAmountEmployer: salaryRecord.socialSecurityAmountEmployer ?? null,
    taxAmount: salaryRecord.taxAmount ?? null,
    trainingFundEmployeeAmount: salaryRecord.trainingFundEmployeeAmount ?? null,
    trainingFundEmployeePercentage: salaryRecord.trainingFundEmployeePercentage ?? null,
    trainingFundEmployerAmount: salaryRecord.trainingFundEmployerAmount ?? null,
    trainingFundEmployerPercentage: salaryRecord.trainingFundEmployerPercentage ?? null,
    trainingFundId: salaryRecord.trainingFundId ?? null,
    travelAndSubsistence: salaryRecord.travelAndSubsistence ?? null,
    vacationTakeout: salaryRecord.vacationTakeout ?? null,
    reserveDutyPay: salaryRecord.reserveDutyPay ?? null,
    voluntaryDeductions: salaryRecord.voluntaryDeductions ?? null,
    workDays: salaryRecord.workDays ?? null,
    zkufot: salaryRecord.zkufot ?? null,
  };
}

/** The changes of `updateSalaryRecord`, ready for `SalariesProvider.updateSalaryRecord`. */
export function manualSalaryRecordEdit(
  salaryRecord: SalaryRecordEditInput,
  options: { normalizeMonth: boolean },
) {
  const { addedVacationDays: _added, ...rest } = salaryRecord;
  const leave = manualLeaveFields(salaryRecord);
  const setsBalance = leave.vacationDaysBalance != null || leave.sicknessDaysBalance != null;
  return {
    ...rest,
    ...leave,
    // A record with no source (written before sources were recorded) cannot hold a balance: one
    // typed in makes it a manual record. A record's existing source is always kept.
    source: setsBalance ? 'MANUAL' : null,
    month:
      options.normalizeMonth && salaryRecord.month
        ? normalizeSalaryMonth(salaryRecord.month)
        : salaryRecord.month,
  };
}
