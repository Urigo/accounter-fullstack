import { describe, expect, it } from 'vitest';
import { getRules } from '@accounter/israeli-payroll';
import { recordedFormMonths } from '../form106-salary-records.helper.js';
import type { SalaryHistoryRow } from '../ytd-state.helper.js';

/** A made-up salary record: deposits on the base salary, in whole shekels. */
function record(overrides: Partial<SalaryHistoryRow> = {}): SalaryHistoryRow {
  return {
    month: '2025-01',
    base_salary: 12_345,
    global_additional_hours: null,
    bonus: null,
    gift: null,
    recovery: null,
    vacation_takeout: null,
    travel_and_subsistence: null,
    tax_amount: '1000',
    social_security_amount_employee: '400',
    social_security_amount_employer: '500',
    health_payment_amount: '450',
    pension_employee_amount: '741',
    pension_employee_percentage: '6',
    pension_employer_amount: '802',
    pension_employer_percentage: '6.5',
    compensations_employer_amount: '1028',
    training_fund_employee_amount: null,
    training_fund_employer_amount: null,
    zkufot: null,
    vacation_days_balance: null,
    sickness_days_balance: null,
    ...overrides,
  };
}

const monthsOf = (rows: SalaryHistoryRow[]) =>
  recordedFormMonths({
    year: 2025,
    rows,
    payslips: [],
    startDate: '2024-01-01',
    creditPointsOfMonth: () => 2.25,
  });

describe('recordedFormMonths', () => {
  it('takes the amounts of the record, and the imputed income into the taxable salary', () => {
    const [month] = monthsOf([record({ gift: 300, reserve_duty_pay: '55', zkufot: '20' })]);
    expect(month).toMatchObject({
      month: '2025-01',
      taxableSalary: 12_720,
      incomeTax: 1000,
      nationalInsurance: 400,
      health: 450,
      pensionEmployee: 741,
      pensionEmployer: 802,
      severance: 1028,
      creditPoints: 2.25,
    });
  });

  it('finds the exact wage behind a deposit rounded to whole shekels', () => {
    // 741 / 6% would be 12,350
    expect(monthsOf([record()])[0].pensionWage).toBe(12_345);
    // the deposit covers the global overtime too
    expect(
      monthsOf([record({ base_salary: 10_000, global_additional_hours: 2345 })])[0].pensionWage,
    ).toBe(12_345);
    // neither fits: the deposit over its rate
    expect(monthsOf([record({ base_salary: 20_000 })])[0].pensionWage).toBe(12_350);
    expect(monthsOf([record()])[0].trainingFundWage).toBe(0);
  });

  it('shows no taxable part of the deposits that the record did not tax', () => {
    const deposits = {
      base_salary: 20_000,
      training_fund_employer_amount: 1500,
      training_fund_employer_percentage: 7.5,
    };
    const [untaxed] = monthsOf([record(deposits)]);
    expect(untaxed.excess).toEqual({ employerPension: 0, trainingFund: 0, severance: 0 });
    const [taxed] = monthsOf([record({ ...deposits, zkufot: 400 })]);
    expect(taxed.excess.trainingFund).toBeCloseTo(1500 - 0.075 * 15_712, 0);
  });

  it('takes what only Form 126 asks for', () => {
    const [month] = monthsOf([
      record({ bonus: 200, recovery: 300, training_fund_employee_amount: '309', zkufot: '20' }),
    ]);
    expect(month).toMatchObject({
      gross: 12_845,
      nationalInsuranceEmployer: 500,
      trainingFundEmployee: 309,
      // no deposit passes its ceiling, so the imputed income is benefits in kind
      otherImputed: 20,
      oneOffPay: 500,
    });
    expect(month.creditPointsValue).toBe(
      2.25 * getRules('2025-01').incomeTax.creditPointValue,
    );
  });

  it('keeps to the year, oldest month first', () => {
    const months = monthsOf([
      record({ month: '2025-03' }),
      record({ month: '2024-12' }),
      record({ month: '2025-01' }),
    ]);
    expect(months.map(month => month.month)).toEqual(['2025-01', '2025-03']);
  });
});
