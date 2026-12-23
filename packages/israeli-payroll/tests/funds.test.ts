import { describe, expect, it } from 'vitest';
import {
  calculateMonths,
  calculatePayslip,
  checkPensionObligations,
  employerDepositExcess,
  emptyExcess,
  MANDATORY_PENSION,
  PAY_ITEM_CATALOG,
  payItemFlags,
} from '../src/index.js';
import { man, months, pension, salaryMonth, trainingFund, warningCodes } from './helpers.js';

describe('employer deposit excess (שווי)', () => {
  it('training fund: 7.5% of a wage above 15,712, cumulative so the year rounds once', () => {
    const slips = calculateMonths(
      months(2026).map(m => salaryMonth(man, m, 20000, { funds: { pension, trainingFund } })),
    );
    // 1,500 − 7.5% × 15,712 = 321.60 a month
    expect(slips.slice(0, 4).map(s => s.imputed.trainingFund)).toEqual([322, 321, 322, 321]);
    expect(slips[11]!.ytd.excess.trainingFund.booked).toBe(3859);
    expect(slips[0]!.taxableIncome).toBe(20322);
    expect(slips[0]!.insurableIncome).toBe(20322);
    expect(slips[0]!.benefits.map(b => b.code)).toEqual(['TRAINING_FUND_EXCESS']);
  });

  it('training fund monthly method and off', () => {
    const monthly = calculateMonths(
      months(2026, 1, 2).map(m =>
        salaryMonth(man, m, 20000, {
          funds: { trainingFund },
          options: { trainingFundExcess: 'monthly' },
        }),
      ),
    );
    expect(monthly.map(s => s.imputed.trainingFund)).toEqual([322, 322]);
    const off = calculatePayslip(
      salaryMonth(man, '2026-01', 20000, {
        funds: { trainingFund },
        options: { trainingFundExcess: 'off' },
      }),
    );
    expect(off.imputed.trainingFund).toBe(0);
  });

  it('a wage below the ceiling has no excess, and a later higher month uses the unused room', () => {
    const slips = calculateMonths([
      salaryMonth(man, '2026-01', 10000, { funds: { trainingFund } }),
      salaryMonth(man, '2026-02', 20000, { funds: { trainingFund } }),
    ]);
    expect(slips[0]!.imputed.trainingFund).toBe(0);
    // deposits 750 + 1,500 = 2,250; exempt min(7.5% × 30,000, 2 × 1,178.40) = 2,250: none yet
    expect(slips[1]!.imputed.trainingFund).toBe(0);
  });

  it('employer pension and disability above 7.5% of 2.5 × the average wage (section 3(ה3), 2026)', () => {
    const terms = { ...pension, disabilityPct: 1 };
    const slips = calculateMonths(
      months(2026, 1, 2).map(m => salaryMonth(man, m, 50000, { funds: { pension: terms } })),
    );
    // 3,250 + 500 − 7.5% × 34,423 = 1,168.275
    expect(slips.map(s => s.imputed.employerPension)).toEqual([1168, 1169]);
    // severance 8.33% = 4,165, exempt 45,600 / 12 = 3,800
    expect(slips.map(s => s.imputed.severance)).toEqual([365, 365]);
    expect(slips[0]!.taxableIncome).toBe(50000 + 1168 + 365);
    // 45א: 6% of 50,000 is far above 7% × 9,700
    expect(slips[0]!.incomeTax.pensionCredit).toBeCloseTo(237.65, 2);
  });

  it('overrides replace the computed excess and are booked', () => {
    const slips = calculateMonths([
      salaryMonth(man, '2026-01', 50000, {
        funds: { pension },
        overrides: { employerPensionBenefit: 0, severanceBenefit: 0 },
      }),
      salaryMonth(man, '2026-02', 50000, { funds: { pension } }),
    ]);
    expect(slips[0]!.imputed.employerPension).toBe(0);
    // February catches up January's excess under the cumulative method: 2 × (3,250 − 2,581.725)
    expect(slips[1]!.imputed.employerPension).toBe(1337);
  });

  it('the bare excess function', () => {
    const r = employerDepositExcess({
      method: 'cumulative',
      state: emptyExcess(),
      deposit: 1500,
      wage: 20000,
      exemptRate: 0.075,
      monthlyWageCap: 15712,
      months: 1,
      rounding: 'agora',
    });
    expect(r.benefit).toBe(321.6);
    expect(r.state).toEqual({ deposits: 1500, exemptBase: 1500, booked: 321.6 });
  });

  it('deposits are calculated on the pensionable items, a wage cap or a set wage', () => {
    const slip = calculatePayslip(
      salaryMonth(man, '2026-01', 20000, {
        payItems: [
          { code: 'BASE_SALARY', amount: 20000 },
          { code: 'TRAVEL', amount: 300 },
          { code: 'FIXED_ALLOWANCE', amount: 1000 },
        ],
        funds: {
          pension: { ...pension, wageCap: 15000 },
          trainingFund: { ...trainingFund, wage: 15712 },
        },
      }),
    );
    // 21,000 of pensionable items, capped at 15,000
    expect(slip.pensionableWage).toBe(15000);
    expect(slip.pension).toMatchObject({
      wage: 15000,
      employee: 900,
      employer: 975,
      severance: 1250,
    });
    expect(slip.trainingFund).toMatchObject({ wage: 15712, employee: 393, employer: 1178 });
    expect(slip.imputed.trainingFund).toBe(0);
  });
});

describe('pension extension order', () => {
  it('6% / 6.5% / 6% from the 7th month, or the 4th with an existing fund', () => {
    expect(MANDATORY_PENSION).toMatchObject({ employeePct: 6, employerPct: 6.5, severancePct: 6 });
    const base = { startDate: '2026-01-10', gender: 'male' as const, birthDate: '1990-01-01' };
    expect(checkPensionObligations({ ...base, month: '2026-06' })).toEqual([]);
    expect(checkPensionObligations({ ...base, month: '2026-07' }).map(i => i.code)).toEqual([
      'PENSION_MISSING',
    ]);
    expect(
      checkPensionObligations({ ...base, month: '2026-04', hadPensionBefore: true }).map(
        i => i.code,
      ),
    ).toEqual(['PENSION_MISSING']);
  });

  it('flags rates below the minimum', () => {
    const issues = checkPensionObligations({
      month: '2026-07',
      startDate: '2020-01-01',
      pension: { employeePct: 5.5, employerPct: 5, disabilityPct: 1, severancePct: 5 },
    });
    expect(issues.map(i => i.code)).toEqual([
      'PENSION_EMPLOYEE_BELOW_MINIMUM',
      'PENSION_EMPLOYER_BELOW_MINIMUM',
      'SEVERANCE_BELOW_MINIMUM',
    ]);
    // disability counts toward the employer's 6.5%
    expect(
      checkPensionObligations({
        month: '2026-07',
        startDate: '2020-01-01',
        pension: { employeePct: 6, employerPct: 5.5, disabilityPct: 1, severancePct: 6 },
      }),
    ).toEqual([]);
  });

  it('does not apply before age 21 (men) or 20 (women)', () => {
    const young = { month: '2026-07', startDate: '2020-01-01', birthDate: '2006-01-01' };
    expect(checkPensionObligations({ ...young, gender: 'male' })).toEqual([]);
    expect(checkPensionObligations({ ...young, gender: 'female' }).map(i => i.code)).toEqual([
      'PENSION_MISSING',
    ]);
  });

  it('payslip warnings', () => {
    expect(warningCodes(calculatePayslip(salaryMonth(man, '2026-07', 15000)))).toContain(
      'PENSION_MISSING',
    );
    const ok = calculatePayslip(salaryMonth(man, '2026-07', 15000, { funds: { pension } }));
    expect(warningCodes(ok)).toEqual([]);
  });
});

describe('global overtime', () => {
  const withOvertime = (extra = {}) =>
    salaryMonth(man, '2026-07', 15000, {
      payItems: [
        { code: 'BASE_SALARY', amount: 15000 },
        { code: 'GLOBAL_OVERTIME', amount: 3000 },
      ],
      funds: { pension },
      ...extra,
    });

  it('is not pensionable by default, and says so', () => {
    expect(payItemFlags('GLOBAL_OVERTIME').pensionable).toBe(false);
    const slip = calculatePayslip(withOvertime());
    expect(slip.pensionableWage).toBe(15000);
    expect(warningCodes(slip)).toEqual(['GLOBAL_OVERTIME_NOT_PENSIONABLE']);
  });

  it('is pensionable with the option or the item flag', () => {
    const slip = calculatePayslip(withOvertime({ options: { globalOvertimePensionable: true } }));
    expect(slip.pensionableWage).toBe(18000);
    expect(slip.pension.employee).toBe(1080);
    expect(warningCodes(slip)).toEqual([]);
  });
});

describe('pay item catalog', () => {
  it('reimbursements are paid but neither taxed nor insured', () => {
    const slip = calculatePayslip(
      salaryMonth(man, '2026-07', 10000, {
        payItems: [
          { code: 'BASE_SALARY', amount: 10000 },
          { code: 'REIMBURSEMENT', amount: 500 },
        ],
        funds: { pension },
      }),
    );
    expect(slip.gross).toBe(10000);
    expect(slip.reimbursements).toBe(500);
    expect(slip.taxableIncome).toBe(10000);
    expect(slip.netToPay).toBe(slip.netSalary + 500);
  });

  it('bonuses and 13th salary are Bituach Leumi additional payments; monthly bonuses are not', () => {
    expect(PAY_ITEM_CATALOG.BONUS.blAdditionalPayment).toBe(true);
    expect(PAY_ITEM_CATALOG.THIRTEENTH_SALARY.blAdditionalPayment).toBe(true);
    expect(PAY_ITEM_CATALOG.MONTHLY_BONUS.blAdditionalPayment).toBe(false);
    expect(PAY_ITEM_CATALOG.RESERVE_DUTY_PAY.inPrintedTaxableIncome).toBe(false);
    expect(payItemFlags('SOMETHING_NEW')).toMatchObject({
      taxable: true,
      insurable: true,
      paid: true,
      pensionable: false,
    });
    expect(payItemFlags('TRAVEL', { taxable: false }).taxable).toBe(false);
  });

  it('every catalog entry has Hebrew and English labels', () => {
    for (const [code, def] of Object.entries(PAY_ITEM_CATALOG)) {
      expect(def.code).toBe(code);
      expect(def.label.length).toBeGreaterThan(2);
      expect(def.labelHe).toMatch(/[֐-׿]/);
    }
  });
});
