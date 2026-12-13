import { describe, expect, it } from 'vitest';
import { payslipToSalaryRecord, type FinalizeWorkerContext } from '../../../payroll/helpers/finalize-mapping.helper.js';
import {
  calculateWorkerMonth,
  emptyYtdState,
  type EngineWorkerMonth,
} from '../../../payroll/helpers/payroll-engine.js';
import {
  OWNER_ID,
  PENSION_FUND_ID,
  workerMonth,
} from '../../../payroll/helpers/__tests__/payroll-fixtures.js';
import {
  employerCostBreakdownOfSalaryRecord,
  employerCostOfSalaryRecord,
} from '../employer-cost.helper.js';

/**
 * Ties the salary employer cost (what the ledger books and form 973 reads) to the employer cost
 * of the payroll payslip (`israeli-payroll/src/payslip.ts`, `employerCost`).
 *
 * Both are built from the same payslip: payroll calculates it, finalize maps it to a salary row
 * (rounding each amount to 2 decimals) and the helper reads the row back. The only difference
 * that is allowed is expense reimbursements, which payroll counts and a salary row cannot hold.
 */

const context: FinalizeWorkerContext = {
  ownerId: OWNER_ID,
  chargeId: '00000000-0000-4000-8000-0000000000cc',
  nationalId: '000000018',
  jobPercentage: 100,
  hours: null,
  hourlyRate: null,
  pensionRates: { employee: 6, employer: 6.5, severance: 8.33 },
  trainingFundRates: { employee: 2.5, employer: 7.5 },
};

/** Finalize rounds every amount it stores to 2 decimals. */
const PER_COMPONENT = 0.01;
/** A total of up to eleven amounts, each rounded by finalize, against the payslip's one rounding. */
const TOTAL_TOLERANCE = 0.06;

function parityOf(worker: EngineWorkerMonth) {
  const payslip = calculateWorkerMonth(worker, emptyYtdState(2026));
  const record = payslipToSalaryRecord(payslip, context);
  // the helper reads the database's snake_case columns
  const row = {
    base_salary: record.baseSalary,
    global_additional_hours: record.globalAdditionalHours,
    bonus: record.bonus,
    gift: record.gift,
    recovery: record.recovery,
    vacation_takeout: record.vacationTakeout,
    travel_and_subsistence: record.travelAndSubsistence,
    social_security_amount_employer: record.socialSecurityAmountEmployer,
    pension_employer_amount: record.pensionEmployerAmount,
    compensations_employer_amount: record.compensationsEmployerAmount,
    training_fund_employer_amount: record.trainingFundEmployerAmount,
  };
  return { payslip, row };
}

function expectParity(worker: EngineWorkerMonth) {
  const { payslip, row } = parityOf(worker);
  const breakdown = employerCostBreakdownOfSalaryRecord(row);

  expect(Math.abs(breakdown.salaryExpense - payslip.gross)).toBeLessThanOrEqual(
    PER_COMPONENT * 7,
  );
  expect(Math.abs(breakdown.socialSecurityEmployer - payslip.nationalInsuranceEmployer)).toBeLessThanOrEqual(
    PER_COMPONENT,
  );
  // payroll folds the disability insurance into the employer pension
  expect(Math.abs(breakdown.pensionEmployer - payslip.pensionEmployer)).toBeLessThanOrEqual(
    PER_COMPONENT,
  );
  expect(Math.abs(breakdown.compensationsEmployer - payslip.severance)).toBeLessThanOrEqual(
    PER_COMPONENT,
  );
  expect(Math.abs(breakdown.trainingFundEmployer - payslip.trainingFundEmployer)).toBeLessThanOrEqual(
    PER_COMPONENT,
  );

  const expected = payslip.employerCost - payslip.reimbursements;
  expect(Math.abs(employerCostOfSalaryRecord(row) - expected)).toBeLessThanOrEqual(
    TOTAL_TOLERANCE,
  );
  return { payslip, row };
}

describe('employer cost parity with payroll payslips', () => {
  it('matches for a plain monthly employee', () => {
    const { payslip } = expectParity(
      workerMonth({ pension: null, trainingFund: null }),
    );
    expect(payslip.employerCost).toBeGreaterThan(payslip.gross);
  });

  it('matches with a pension (disability insurance included), severance and a training fund', () => {
    const base = workerMonth({
      terms: { globalOvertimeAmount: 1000 },
      inputs: {
        payItems: [
          { code: 'BONUS', amount: 2000, pensionable: true, taxable: true },
          { code: 'TRAVEL', amount: 250, pensionable: false, taxable: true },
        ],
      },
    });
    const worker: EngineWorkerMonth = {
      ...base,
      pension: { ...base.pension!, fundId: PENSION_FUND_ID, disabilityRate: 1 },
    };
    const { payslip } = expectParity(worker);
    expect(payslip.pensionEmployer).toBeGreaterThan(0);
    expect(payslip.severance).toBeGreaterThan(0);
    expect(payslip.trainingFundEmployer).toBeGreaterThan(0);
    // the disability part is inside the employer pension, so the two definitions agree on it
    const withoutDisability = parityOf(base).payslip;
    expect(payslip.pensionEmployer).toBeGreaterThan(withoutDisability.pensionEmployer);
  });

  it('differs from payroll by exactly the reimbursements', () => {
    const { payslip, row } = expectParity(
      workerMonth({
        inputs: {
          payItems: [{ code: 'REIMBURSEMENT', amount: 300, pensionable: false, taxable: false }],
        },
      }),
    );
    expect(payslip.reimbursements).toBe(300);
    expect(
      Math.abs(payslip.employerCost - employerCostOfSalaryRecord(row) - 300),
    ).toBeLessThanOrEqual(TOTAL_TOLERANCE);
  });
});
