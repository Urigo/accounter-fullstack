import type { Currency } from '../../../shared/enums.js';
import { endOfTimelessMonth } from '../../../shared/helpers/index.js';
import type { LedgerProto, TimelessDateString } from '../../../shared/types/index.js';
import type { AdminContext } from '../../admin-context/types.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { RECONCILIATION_TOLERANCE } from '../../payroll/helpers/reconciliation.helper.js';
import { employerCostBreakdownOfSalaryRecord } from '../../salaries/helpers/employer-cost.helper.js';
import type { IGetSalaryRecordsByChargeIdsResult } from '../../salaries/types.js';
import { LedgerError } from './utils.helper.js';

function generateEntryRaw(
  accountId: string,
  amount: number,
  month: string,
  transactionDate: TimelessDateString,
  ownerId: string,
  isCreditor: boolean,
  chargeId: string,
  defaultLocalCurrency: Currency,
): LedgerProto {
  return {
    id: `${accountId}|${month}`,
    invoiceDate: transactionDate,
    valueDate: transactionDate,
    currency: defaultLocalCurrency,
    ...(isCreditor ? { creditAccountID1: accountId } : { debitAccountID1: accountId }),
    localCurrencyCreditAmount1: amount,
    localCurrencyDebitAmount1: amount,
    description: `${month} salary: ${accountId}`,
    isCreditorCounterparty: false,
    ownerId,
    chargeId,
  };
}

function getTotalPension(salaryRecord: IGetSalaryRecordsByChargeIdsResult): number {
  const pensionEmployerAmount = Number(salaryRecord.pension_employer_amount ?? '0');
  const pensionEmployeeAmount = Number(salaryRecord.pension_employee_amount ?? '0');
  const compensationsEmployerAmount = Number(salaryRecord.compensations_employer_amount ?? '0');

  const totalPension = pensionEmployeeAmount + pensionEmployerAmount + compensationsEmployerAmount;

  return totalPension;
}

function getTotalTrainingFund(salaryRecord: IGetSalaryRecordsByChargeIdsResult) {
  const trainingFundEmployerAmount = Number(salaryRecord.training_fund_employer_amount ?? '0');
  const trainingFundEmployeeAmount = Number(salaryRecord.training_fund_employee_amount ?? '0');
  const totalTrainingFund = trainingFundEmployeeAmount + trainingFundEmployerAmount;

  return totalTrainingFund;
}

/**
 * The net salary of a record: its pay less what was withheld from it. Below zero when that comes to
 * more than the pay, as in a month on unpaid leave whose deposits went on.
 */
function getNetSalary(salaryRecord: IGetSalaryRecordsByChargeIdsResult): number {
  return (
    employerCostBreakdownOfSalaryRecord(salaryRecord).salaryExpense -
    Number(salaryRecord.social_security_amount_employee ?? '0') -
    Number(salaryRecord.health_payment_amount ?? '0') -
    Number(salaryRecord.tax_amount ?? '0') -
    Number(salaryRecord.pension_employee_amount ?? '0') -
    Number(salaryRecord.training_fund_employee_amount ?? '0')
  );
}

type MonthlyLedgerProto = { taxCategoryId: string; amount: number; isCredit: boolean };

export function generateEntriesFromSalaryRecords(
  salaryRecords: IGetSalaryRecordsByChargeIdsResult[],
  charge: IGetChargesByIdsResult,
  adminContext: Pick<AdminContext, 'salaries' | 'authorities' | 'defaultLocalCurrency'>,
): {
  entries: LedgerProto[];
  monthlyEntriesProto: MonthlyLedgerProto[];
  month: string;
} {
  const {
    salaries: { taxDeductionsBusinessId },
    authorities: { socialSecurityBusinessId },
    defaultLocalCurrency,
    salaries,
  } = adminContext;
  const chargeId = charge.id;

  if (!salaryRecords.length) {
    throw new LedgerError(`No salary records found for charge ${chargeId}`);
  }
  if (!taxDeductionsBusinessId) {
    throw new LedgerError('Tax deductions business is not set');
  }

  const entries: LedgerProto[] = [];

  function generateEntry(
    chargeId: string,
    accountId: string,
    amount: number,
    month: string,
    isCreditor = true,
  ) {
    return generateEntryRaw(
      accountId,
      amount,
      month,
      endOfTimelessMonth(`${month}-01` as TimelessDateString),
      charge.owner_id,
      isCreditor,
      chargeId,
      defaultLocalCurrency,
    );
  }

  const amountPerBusiness: Record<string, number> = {};
  const taxAmountPerMonth: Record<string, number> = {};
  let month: string | undefined = undefined;

  // expenses
  let salaryExpensesAmount = 0;
  let socialSecurityExpensesAmount = 0;
  let pensionFundExpensesAmount = 0;
  let compensationProvidentFundExpensesAmount = 0;
  let trainingFundExpensesAmount = 0;
  let zkufotAmount = 0;

  for (const salaryRecord of salaryRecords) {
    // record validations
    if (!salaryRecord.base_salary) {
      throw new LedgerError(
        `Base salary record for ${salaryRecord.month}, employee ID=${salaryRecord.employee_id}  is missing amount`,
      );
    }

    month ??= salaryRecord.month;

    const employerCost = employerCostBreakdownOfSalaryRecord(salaryRecord);
    const { salaryExpense } = employerCost;

    // a net below zero is what the employee owes: a debit
    const netSalary = getNetSalary(salaryRecord);
    entries.push(
      generateEntry(
        charge.id,
        salaryRecord.employee_id,
        Math.abs(netSalary),
        salaryRecord.month,
        netSalary >= 0,
      ),
    );

    // salary expenses handling
    salaryExpensesAmount += salaryExpense;

    // social security handling
    const socialSecurityEmployeeAmount = Number(
      salaryRecord.social_security_amount_employee ?? '0',
    );
    const socialSecurityEmployerAmount = employerCost.socialSecurityEmployer;
    const HealthPaymentAmount = Number(salaryRecord.health_payment_amount ?? '0');
    amountPerBusiness[socialSecurityBusinessId] ??= 0;
    amountPerBusiness[socialSecurityBusinessId] +=
      socialSecurityEmployeeAmount + socialSecurityEmployerAmount + HealthPaymentAmount;
    socialSecurityExpensesAmount += employerCost.socialSecurityEmployer;

    // pension handling
    const totalPension = getTotalPension(salaryRecord);
    const pensionAccount = salaryRecord.pension_fund_id;
    if (totalPension > 0) {
      if (!pensionAccount) {
        throw new LedgerError(`Missing pension account for charge ID=${chargeId}`);
      }
      amountPerBusiness[pensionAccount] ??= 0;
      amountPerBusiness[pensionAccount] += totalPension;
    }
    pensionFundExpensesAmount += employerCost.pensionEmployer;
    compensationProvidentFundExpensesAmount += employerCost.compensationsEmployer;

    // training fund handling
    const totalTrainingFund = getTotalTrainingFund(salaryRecord);
    const trainingFundAccount = salaryRecord.training_fund_id;
    if (totalTrainingFund > 0) {
      if (!trainingFundAccount) {
        throw new LedgerError(`Missing training fund account for charge ID=${chargeId}`);
      }
      amountPerBusiness[trainingFundAccount] ??= 0;
      amountPerBusiness[trainingFundAccount] += totalTrainingFund;
    }
    trainingFundExpensesAmount += employerCost.trainingFundEmployer;

    // tax handling
    taxAmountPerMonth[salaryRecord.month] ??= 0;
    taxAmountPerMonth[salaryRecord.month] += Number(salaryRecord.tax_amount ?? '0');

    // zkufot handling
    zkufotAmount += Number(salaryRecord.zkufot ?? '0');
  }

  if (!month) {
    throw new LedgerError(`No month found for salary charge ID=${chargeId}`);
  }

  // generate pension/training funds entries
  for (const [businessId, amount] of Object.entries(amountPerBusiness)) {
    if (amount) {
      entries.push(generateEntry(charge.id, businessId, amount, month));
    }
  }

  // generate tax entries
  for (const [month, amount] of Object.entries(taxAmountPerMonth)) {
    if (amount > 0) {
      entries.push(generateEntry(charge.id, taxDeductionsBusinessId, amount, month));
    }
  }

  const monthlyEntriesProto = getMonthlyExpensesEntriesProto({
    salaryExpensesAmount,
    socialSecurityExpensesAmount,
    pensionFundExpensesAmount,
    compensationProvidentFundExpensesAmount,
    trainingFundExpensesAmount,
    zkufotAmount,
    salaries,
  });

  return {
    entries,
    monthlyEntriesProto,
    month,
  };
}

export function getMonthlyExpensesEntriesProto({
  salaryExpensesAmount,
  socialSecurityExpensesAmount,
  pensionFundExpensesAmount,
  compensationProvidentFundExpensesAmount,
  trainingFundExpensesAmount,
  zkufotAmount,
  salaries,
}: {
  salaryExpensesAmount: number;
  socialSecurityExpensesAmount: number;
  pensionFundExpensesAmount: number;
  compensationProvidentFundExpensesAmount: number;
  trainingFundExpensesAmount: number;
  zkufotAmount: number;
  salaries: AdminContext['salaries'];
}) {
  const {
    zkufotExpensesTaxCategoryId,
    zkufotIncomeTaxCategoryId,
    socialSecurityExpensesTaxCategoryId,
    salaryExpensesTaxCategoryId,
    trainingFundExpensesTaxCategoryId,
    pensionExpensesTaxCategoryId,
    compensationFundExpensesTaxCategoryId,
  } = salaries;
  if (
    !zkufotExpensesTaxCategoryId ||
    !zkufotIncomeTaxCategoryId ||
    !socialSecurityExpensesTaxCategoryId ||
    !salaryExpensesTaxCategoryId ||
    !trainingFundExpensesTaxCategoryId ||
    !pensionExpensesTaxCategoryId ||
    !compensationFundExpensesTaxCategoryId
  ) {
    throw new LedgerError('Missing salary tax categories');
  }
  const monthlyEntriesProto: MonthlyLedgerProto[] = [
    {
      taxCategoryId: zkufotExpensesTaxCategoryId,
      amount: zkufotAmount,
      isCredit: false,
    },
    {
      taxCategoryId: zkufotIncomeTaxCategoryId,
      amount: zkufotAmount,
      isCredit: true,
    },
    {
      taxCategoryId: socialSecurityExpensesTaxCategoryId,
      amount: socialSecurityExpensesAmount,
      isCredit: false,
    },
    {
      taxCategoryId: salaryExpensesTaxCategoryId,
      amount: salaryExpensesAmount,
      isCredit: false,
    },
    {
      taxCategoryId: trainingFundExpensesTaxCategoryId,
      amount: trainingFundExpensesAmount,
      isCredit: false,
    },
    {
      taxCategoryId: pensionExpensesTaxCategoryId,
      amount: pensionFundExpensesAmount,
      isCredit: false,
    },
    {
      taxCategoryId: compensationFundExpensesTaxCategoryId,
      amount: compensationProvidentFundExpensesAmount,
      isCredit: false,
    },
  ];

  return monthlyEntriesProto;
}

/**
 * Expenses refunded to employees with a salary, as stand-in credits to split a salary batch by:
 * the batch transfers each refunded employee the refund on top of the net salary, while the
 * credit to the employee is on the charge of the expense. An employee with a transfer of their
 * own is left out (the transfer already debits them the whole amount). The entries are only for
 * splitting the batch, never stored.
 */
export function salaryRefundBatchEntries(params: {
  refunds: ReadonlyMap<string, number>;
  /** the charge's transfers to a single counterparty */
  ownTransferEntries: readonly LedgerProto[];
  date: TimelessDateString;
  ownerId: string;
  chargeId: string;
  currency: Currency;
}): LedgerProto[] {
  return [...params.refunds.entries()]
    .filter(([employeeId, amount]) => {
      if (amount <= 0) {
        return false;
      }
      return params.ownTransferEntries.every(entry => entry.debitAccountID1 !== employeeId);
    })
    .map(([employeeId, amount]) => ({
      id: `${employeeId}|refund`, // NOTE: this field is dummy
      invoiceDate: params.date,
      valueDate: params.date,
      currency: params.currency,
      creditAccountID1: employeeId,
      localCurrencyCreditAmount1: amount,
      localCurrencyDebitAmount1: amount,
      isCreditorCounterparty: false,
      ownerId: params.ownerId,
      chargeId: params.chargeId,
    }));
}

/** How the transfer to an employee differs from the net salaries of a charge's records. */
export interface EmployeeTransfer {
  /** what is held back of the credits to the employee, to settle what they owe */
  withheld: number;
  /** what the transfer leaves on the employee's account; below zero when they owe it */
  balance: number;
}

/**
 * How a salary charge pays each of its employees. The records credit them their net salaries, and
 * the transfers can differ from that:
 *
 * - voluntary deductions (the repayment of an advance) are held back. They stay on the employee's
 *   account, to settle the debt that another charge booked;
 * - a net below zero is not transferred. The employee owes it, until a later salary deducts it;
 * - expenses refunded with the salary are transferred on top. The charges of the expenses owe them.
 */
export function salaryTransfers(
  salaryRecords: readonly IGetSalaryRecordsByChargeIdsResult[],
  refunds: ReadonlyMap<string, number>,
): Map<string, EmployeeTransfer> {
  const transfers = new Map<string, EmployeeTransfer>();
  const employeeIds = new Set([
    ...salaryRecords.map(record => record.employee_id),
    ...refunds.keys(),
  ]);
  for (const employeeId of employeeIds) {
    let net = 0;
    let withheld = 0;
    let deductions = 0;
    for (const record of salaryRecords) {
      if (record.employee_id !== employeeId) {
        continue;
      }
      const recordNet = getNetSalary(record);
      net += recordNet;
      deductions += Number(record.voluntary_deductions ?? '0');
      withheld += Math.max(0, -recordNet);
    }
    const transferred = Math.max(0, net - deductions + (refunds.get(employeeId) ?? 0));
    transfers.set(employeeId, { withheld: withheld + deductions, balance: net - transferred });
  }
  return transfers;
}

/**
 * The credits to employees as a salary batch transfers them: less what is held back of them (see
 * `salaryTransfers`), and without those that nothing is left of.
 */
export function withholdFromCredits(
  credits: readonly LedgerProto[],
  transfers: ReadonlyMap<string, EmployeeTransfer>,
): LedgerProto[] {
  const left = new Map<string, number>();
  return credits.flatMap(credit => {
    const employeeId = credit.creditAccountID1;
    const toWithhold = employeeId
      ? (left.get(employeeId) ?? transfers.get(employeeId)?.withheld ?? 0)
      : 0;
    if (!employeeId || toWithhold <= 0) {
      return [credit];
    }
    const withheld = Math.min(toWithhold, credit.localCurrencyCreditAmount1);
    left.set(employeeId, toWithhold - withheld);
    const amount = credit.localCurrencyCreditAmount1 - withheld;
    return amount < 0.005
      ? []
      : [{ ...credit, localCurrencyCreditAmount1: amount, localCurrencyDebitAmount1: amount }];
  });
}

/**
 * Which employees the salary ledger may leave open: those left with exactly the balance that their
 * transfer leaves (see `salaryTransfers`). A refunded employee with any other balance is an error.
 */
export function employeeOpenBalances(
  transfers: ReadonlyMap<string, EmployeeTransfer>,
  refunds: ReadonlyMap<string, number>,
  ledgerBalance: ReadonlyMap<string, { amount: number }>,
): { allowed: string[]; errors: string[] } {
  const allowed: string[] = [];
  const errors: string[] = [];
  for (const [employeeId, { balance: expected }] of transfers) {
    const balance = ledgerBalance.get(employeeId)?.amount ?? 0;
    const refund = refunds.get(employeeId);
    if (Math.abs(balance - expected) < 0.005) {
      allowed.push(employeeId);
    } else if (refund !== undefined) {
      const gap = Math.round(Math.abs(expected + refund - balance) * 100) / 100;
      errors.push(
        `Employee ID="${employeeId}" was paid ${gap} besides their salary records, but the expenses recorded as refunded to them with this salary come to ${refund}`,
      );
    }
  }
  return { allowed, errors };
}

/**
 * Whether what a salary charge leaves on the account of Bituach Leumi is only rounding. Every payslip
 * rounds its own contributions, and the monthly report (form 102) the total of them, so the payment
 * can be a shekel or two away from the salary records.
 */
export function isSocialSecurityRounding(params: {
  socialSecurityBusinessId: string;
  ledgerBalance: ReadonlyMap<string, { amount: number }>;
  salaryRecordsCount: number;
  /** the charge's entries of payments to a single counterparty */
  paymentEntries: readonly LedgerProto[];
}): boolean {
  const { socialSecurityBusinessId, ledgerBalance, salaryRecordsCount, paymentEntries } = params;
  const balance = ledgerBalance.get(socialSecurityBusinessId)?.amount ?? 0;
  const difference = Math.round(Math.abs(balance) * 100) / 100;
  return (
    difference > 0 &&
    difference <= RECONCILIATION_TOLERANCE * salaryRecordsCount &&
    paymentEntries.some(entry => entry.debitAccountID1 === socialSecurityBusinessId)
  );
}
