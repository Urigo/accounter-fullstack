import type { Currency } from '../../../shared/enums.js';
import { endOfTimelessMonth } from '../../../shared/helpers/index.js';
import type { LedgerProto, TimelessDateString } from '../../../shared/types/index.js';
import type { AdminContext } from '../../admin-context/types.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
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

    const directPayment =
      salaryExpense -
      Number(salaryRecord.social_security_amount_employee ?? '0') -
      Number(salaryRecord.health_payment_amount ?? '0') -
      Number(salaryRecord.tax_amount ?? '0') -
      Number(salaryRecord.pension_employee_amount ?? '0') -
      Number(salaryRecord.training_fund_employee_amount ?? '0');
    entries.push(
      generateEntry(charge.id, salaryRecord.employee_id, directPayment, salaryRecord.month),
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

/**
 * Which refunded employees the salary ledger may leave open: an employee paid more than their
 * salary records by exactly the expenses refunded to them (the charges of the expenses owe it).
 * Any other gap of a refunded employee is an error.
 */
export function salaryRefundBalances(
  refunds: ReadonlyMap<string, number>,
  ledgerBalance: ReadonlyMap<string, { amount: number }>,
): { allowed: string[]; errors: string[] } {
  const allowed: string[] = [];
  const errors: string[] = [];
  for (const [employeeId, refund] of refunds) {
    const balance = ledgerBalance.get(employeeId)?.amount ?? 0;
    if (Math.abs(Math.abs(balance) - refund) < 0.005) {
      allowed.push(employeeId);
    } else {
      const gap = Math.round(Math.abs(balance) * 100) / 100;
      errors.push(
        `Employee ID="${employeeId}" was paid ${gap} besides their salary records, but the expenses recorded as refunded to them with this salary come to ${refund}`,
      );
    }
  }
  return { allowed, errors };
}
