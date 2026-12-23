import { describe, expect, it } from 'vitest';
import { payslipToSalaryRecord, type FinalizeWorkerContext } from '../finalize-mapping.helper.js';
import { calculateWorkerMonth, emptyYtdState, type PayslipResult } from '../payroll-engine.js';
import {
  OWNER_ID,
  PENSION_FUND_ID,
  TRAINING_FUND_ID,
  WORKER_ID,
  workerMonth,
} from './payroll-fixtures.js';

const CHARGE_ID = '00000000-0000-4000-8000-0000000000cc';

/** A calculated payslip: base 12,000, global overtime 1,000, travel 250 and differences 500. */
const calculated = calculateWorkerMonth(
  workerMonth({
    terms: { globalOvertimeAmount: 1000 },
    inputs: {
      payItems: [
        { code: 'TRAVEL', amount: 250, pensionable: false, taxable: true },
        { code: 'DIFFERENCE', amount: 500, pensionable: true, taxable: true },
      ],
    },
  }),
  emptyYtdState(2026),
);

function payslip(overrides: Partial<PayslipResult> = {}): PayslipResult {
  return { ...calculated, ...overrides };
}

const context: FinalizeWorkerContext = {
  ownerId: OWNER_ID,
  chargeId: CHARGE_ID,
  nationalId: '000000018',
  jobPercentage: 100,
  hours: null,
  hourlyRate: null,
  pensionRates: { employee: 6, employer: 6.5, severance: 8.33 },
  trainingFundRates: { employee: 2.5, employer: 7.5 },
};

/** The net the salary charge ledger books for a salary row. */
function ledgerNet(row: ReturnType<typeof payslipToSalaryRecord>) {
  const gross =
    row.baseSalary +
    (row.globalAdditionalHours ?? 0) +
    (row.bonus ?? 0) +
    (row.gift ?? 0) +
    (row.recovery ?? 0) +
    (row.vacationTakeout ?? 0) +
    (row.reserveDutyPay ?? 0) +
    (row.travelAndSubsistence ?? 0);
  return (
    gross -
    (row.socialSecurityAmountEmployee ?? 0) -
    (row.healthPaymentAmount ?? 0) -
    (row.taxAmount ?? 0) -
    (row.pensionEmployeeAmount ?? 0) -
    (row.trainingFundEmployeeAmount ?? 0)
  );
}

describe('payslipToSalaryRecord', () => {
  it('maps a payslip to the salary row the ledger books', () => {
    const row = payslipToSalaryRecord(payslip(), context);
    expect(row).toMatchObject({
      ownerId: OWNER_ID,
      chargeId: CHARGE_ID,
      employeeId: WORKER_ID,
      employer: OWNER_ID,
      employee: '000000018',
      month: '2026-01',
      // pay without a column of its own goes into the base salary
      baseSalary: 12_500,
      globalAdditionalHours: 1000,
      bonus: null,
      travelAndSubsistence: 250,
      taxAmount: calculated.incomeTax,
      socialSecurityAmountEmployee: calculated.nationalInsuranceEmployee,
      socialSecurityAmountEmployer: calculated.nationalInsuranceEmployer,
      healthPaymentAmount: calculated.healthInsurance,
      pensionEmployeeAmount: calculated.pensionEmployee,
      pensionEmployeePercentage: 6,
      compensationsEmployerAmount: calculated.severance,
      compensationsEmployerPercentage: 8.33,
      pensionFundId: PENSION_FUND_ID,
      trainingFundId: TRAINING_FUND_ID,
      trainingFundEmployerPercentage: 7.5,
      workDays: 21,
      jobPercentage: 100,
      vacationDaysBalance: calculated.vacationBalance,
    });
    expect(calculated.gross).toBe(13_750);
    expect(row.directPaymentAmount).toBe(calculated.net);
    expect(row.directPaymentAmount).toBeCloseTo(ledgerNet(row), 2);
  });

  it('books the net salary, not the transfer, when the month has a reimbursement', () => {
    const withReimbursement = calculateWorkerMonth(
      workerMonth({
        inputs: {
          payItems: [{ code: 'REIMBURSEMENT', amount: 300, pensionable: false, taxable: false }],
        },
      }),
      emptyYtdState(2026),
    );
    expect(withReimbursement.gross).toBe(12_000);
    expect(withReimbursement.reimbursements).toBe(300);
    expect(withReimbursement.netToPay).toBeCloseTo(withReimbursement.net + 300, 2);
    const row = payslipToSalaryRecord(withReimbursement, context);
    expect(row.baseSalary).toBe(12_000);
    expect(row.directPaymentAmount).toBe(withReimbursement.net);
    expect(row.directPaymentAmount).toBeCloseTo(ledgerNet(row), 2);
  });

  it('fails when there are pension amounts but no pension fund', () => {
    expect(() => payslipToSalaryRecord(payslip({ pensionFundId: null }), context)).toThrow(
      expect.objectContaining({ extensions: { code: 'PAYROLL_FUND_MISSING' } }),
    );
  });

  it('fails when there are training fund amounts but no training fund', () => {
    expect(() => payslipToSalaryRecord(payslip({ trainingFundId: null }), context)).toThrow(
      expect.objectContaining({ extensions: { code: 'PAYROLL_FUND_MISSING' } }),
    );
  });

  it('accepts no fund when there are no fund amounts', () => {
    const row = payslipToSalaryRecord(
      payslip({
        trainingFundId: null,
        trainingFundEmployee: 0,
        trainingFundEmployer: 0,
        net: calculated.net + calculated.trainingFundEmployee,
      }),
      context,
    );
    expect(row.trainingFundId).toBeNull();
    expect(row.trainingFundEmployeeAmount).toBeNull();
  });

  it('fails when the components do not add up to the gross', () => {
    expect(() => payslipToSalaryRecord(payslip({ gross: 14_000 }), context)).toThrow(
      expect.objectContaining({ extensions: { code: 'PAYROLL_COMPONENTS_MISMATCH' } }),
    );
  });

  it('fails when the net has deductions the salary row cannot hold', () => {
    expect(() =>
      payslipToSalaryRecord(payslip({ net: payslip().net - 100 }), context),
    ).toThrow(expect.objectContaining({ extensions: { code: 'PAYROLL_COMPONENTS_MISMATCH' } }));
  });

  it('keeps reserve duty pay and voluntary deductions in columns of their own', () => {
    const withReserve = calculateWorkerMonth(
      workerMonth({ inputs: { reserveDutyPay: 500 } }),
      emptyYtdState(2026),
    );
    const row = payslipToSalaryRecord({ ...withReserve, voluntaryDeductions: 2000 }, context);
    expect(row.reserveDutyPay).toBe(500);
    expect(row.voluntaryDeductions).toBe(2000);
    expect(row.baseSalary).toBe(withReserve.components.base);
    expect(ledgerNet(row)).toBeCloseTo(withReserve.net, 2);
  });
});
