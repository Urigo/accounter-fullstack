import type { YearMonth } from './dates.js';
import { PayrollInputError } from './errors.js';
import { buildForm102, type Form102 } from './forms/form102.js';
import { roundTo } from './money.js';
import { calculatePayslip } from './payslip.js';
import type { PayslipInput, PayslipResult } from './types.js';

export interface FundDeposit {
  employeeId: string;
  fund: 'pension' | 'trainingFund';
  fundId?: string;
  wage: number;
  employee: number;
  employer: number;
  severance: number;
  disability: number;
  total: number;
}

export interface BankTransfer {
  employeeId: string;
  name?: string;
  amount: number;
  bankAccount?: { bankCode: string; branchCode: string; accountNumber: string };
}

export interface PayrollMonth {
  month: YearMonth;
  payslips: PayslipResult[];
  form102: Form102;
  fundDeposits: FundDeposit[];
  bankTransfers: BankTransfer[];
  /** What the employer pays this month. */
  payments: {
    netSalaries: number;
    bituachLeumi: number;
    incomeTax: number;
    pensionFunds: number;
    trainingFunds: number;
    total: number;
  };
}

/**
 * Runs a payroll month for every employee: payslips, Form 102, fund deposits and the net-pay
 * transfers. Each input carries its own year-to-date state.
 */
export function runPayrollMonth(
  month: YearMonth,
  inputs: Array<Omit<PayslipInput, 'month'> & { month?: YearMonth }>,
): PayrollMonth {
  const wrong = inputs.filter(i => i.month && i.month !== month).map(i => i.employee.id);
  if (wrong.length) throw new PayrollInputError(`Inputs for another month: ${wrong.join(', ')}`);
  const ids = inputs.map(i => i.employee.id);
  const duplicate = ids.find((id, i) => ids.indexOf(id) !== i);
  if (duplicate) throw new PayrollInputError(`Employee ${duplicate} appears twice`);
  const payslips = inputs.map(i => calculatePayslip({ ...i, month }));
  const fundDeposits: FundDeposit[] = [];
  for (const s of payslips) {
    if (s.pension.employee || s.pension.employer || s.pension.severance || s.pension.disability) {
      fundDeposits.push({
        employeeId: s.employeeId,
        fund: 'pension',
        ...(s.pension.fundId ? { fundId: s.pension.fundId } : {}),
        wage: s.pension.wage,
        employee: s.pension.employee,
        employer: s.pension.employer,
        severance: s.pension.severance,
        disability: s.pension.disability,
        total: roundTo(
          s.pension.employee + s.pension.employer + s.pension.severance + s.pension.disability,
          2,
        ),
      });
    }
    if (s.trainingFund.employee || s.trainingFund.employer) {
      fundDeposits.push({
        employeeId: s.employeeId,
        fund: 'trainingFund',
        ...(s.trainingFund.fundId ? { fundId: s.trainingFund.fundId } : {}),
        wage: s.trainingFund.wage,
        employee: s.trainingFund.employee,
        employer: s.trainingFund.employer,
        severance: 0,
        disability: 0,
        total: roundTo(s.trainingFund.employee + s.trainingFund.employer, 2),
      });
    }
  }
  const bankTransfers: BankTransfer[] = payslips
    .map((s, i) => ({
      employeeId: s.employeeId,
      ...(inputs[i]!.employee.name ? { name: inputs[i]!.employee.name } : {}),
      amount: s.netToPay,
      ...(inputs[i]!.employee.bankAccount ? { bankAccount: inputs[i]!.employee.bankAccount } : {}),
    }))
    .filter(t => t.amount > 0);
  const form102 = buildForm102(month, payslips, inputs[0]?.options?.rules);
  const sumDeposits = (fund: FundDeposit['fund']) =>
    roundTo(
      fundDeposits.filter(d => d.fund === fund).reduce((a, d) => a + d.total, 0),
      2,
    );
  const netSalaries = roundTo(
    bankTransfers.reduce((a, t) => a + t.amount, 0),
    2,
  );
  const pensionFunds = sumDeposits('pension');
  const trainingFunds = sumDeposits('trainingFund');
  return {
    month,
    payslips,
    form102,
    fundDeposits,
    bankTransfers,
    payments: {
      netSalaries,
      bituachLeumi: form102.bituachLeumi.totalContributions,
      incomeTax: form102.incomeTax.taxWithheld,
      pensionFunds,
      trainingFunds,
      total: roundTo(
        netSalaries +
          form102.bituachLeumi.totalContributions +
          form102.incomeTax.taxWithheld +
          pensionFunds +
          trainingFunds,
        2,
      ),
    },
  };
}
