import { describe, expect, it } from 'vitest';
import {
  bracketTax,
  calculateMonths,
  calculatePayslip,
  carBenefitValue,
  getRules,
  PayrollInputError,
  pensionCredit,
  RULES_VERSION,
  scaleBrackets,
  SUPPORTED_YEARS,
  surtax,
  type PayslipResult,
} from '../src/index.js';
import { man, months, pension, salaryMonth, trainingFund, warningCodes } from './helpers.js';

const sum = (slips: PayslipResult[], f: (s: PayslipResult) => number) =>
  slips.reduce((a, s) => a + f(s), 0);

/** The year's tax liability computed once on the annual figures. */
function annualLiability(year: number, slips: PayslipResult[], points: number) {
  const rules = getRules(`${year}-12`);
  const income = sum(slips, s => s.taxableIncome + s.reserveDutyPay);
  const credit = pensionCredit({
    rules,
    months: 12,
    employeeDeposits: sum(slips, s => s.pension.employee),
    pensionableWage: sum(slips, s => s.pension.wage),
  });
  // the credits are rounded before they come off, as payslips print them
  return Math.round(
    bracketTax(income, scaleBrackets(rules.incomeTax.monthlyBrackets, 12)) -
      Math.round(12 * points * rules.incomeTax.creditPointValue) -
      Math.round(credit) +
      surtax(income, rules, 12),
  );
}

describe('a year of payslips equals the annual liability', () => {
  const salaries = [
    15000, 15000, 15000, 18000, 18000, 18000, 18000, 18000, 25000, 25000, 25000, 25000,
  ];

  it.each(SUPPORTED_YEARS)(
    '%i: raises, a December bonus, pension credit and a training-fund excess',
    year => {
      const slips = calculateMonths(
        months(year).map((m, i) =>
          salaryMonth(man, m, salaries[i]!, {
            payItems: [
              { code: 'BASE_SALARY', amount: salaries[i]! },
              ...(i === 11 ? [{ code: 'BONUS', amount: 60000 }] : []),
            ],
            funds: { pension, trainingFund },
          }),
        ),
      );
      expect(sum(slips, s => s.incomeTax.amount)).toBe(annualLiability(year, slips, 2.25));
      expect(slips[11]!.ytd.incomeTax).toBe(sum(slips, s => s.incomeTax.amount));
      expect(slips.every(s => s.rulesVersion === RULES_VERSION)).toBe(true);
    },
  );

  it.each(SUPPORTED_YEARS)('%i: a high earner pays surtax and the year still adds up', year => {
    const slips = calculateMonths(
      months(year).map(m => salaryMonth(man, m, 70000, { funds: { pension } })),
    );
    expect(slips[11]!.incomeTax.surtax).toBeGreaterThan(0);
    expect(sum(slips, s => s.incomeTax.amount)).toBe(annualLiability(year, slips, 2.25));
  });
});

describe('edge cases', () => {
  it('a month with no salary, only a car benefit: taxed and insured, net is negative', () => {
    const car = carBenefitValue({ listPrice: 200000, pct: 2.48, priceCap: null });
    expect(car).toBe(4960);
    const slip = calculatePayslip({
      employee: man,
      month: '2025-01',
      payItems: [],
      benefits: [{ code: 'CAR', value: car }],
      creditPoints: 2.25,
      funds: { pension },
    });
    expect(slip.gross).toBe(0);
    expect(slip.taxableIncome).toBe(4960);
    expect(slip.insurableIncome).toBe(4960);
    // 496 tax is below the 544.50 credit
    expect(slip.incomeTax.amount).toBe(0);
    expect(slip.bituachLeumi.health).toBe(160);
    expect(slip.bituachLeumi.nationalInsurance).toBe(52);
    expect(slip.netToPay).toBe(-212);
    expect(warningCodes(slip)).toEqual(['NEGATIVE_NET']);
    expect(slip.benefits).toEqual([{ code: 'CAR', label: 'Car usage value', amount: 4960 }]);
  });

  it('a leaver in the middle of the month: band prorated, months counted to date', () => {
    const leaver = { ...man, endDate: '2026-06-15' };
    const slip = calculatePayslip(salaryMonth(leaver, '2026-06', 5000, { funds: { pension } }));
    expect(slip.bituachLeumi.employeeReducedThreshold).toBe(3851.5);
    expect(slip.incomeTax.monthsCounted).toBe(6);
    expect(
      warningCodes(calculatePayslip(salaryMonth(leaver, '2026-07', 0, { payItems: [] }))),
    ).toContain('NOT_EMPLOYED');
  });

  it('an under-18 employee: no employee Bituach Leumi, youth minimum wage, no pension yet', () => {
    const minor = {
      id: 'minor',
      gender: 'female' as const,
      birthDate: '2010-01-15',
      startDate: '2026-03-01',
      jobPercentage: 50,
    };
    const slip = calculatePayslip(salaryMonth(minor, '2026-05', 3000));
    expect(slip.bituachLeumi.category).toBe('under18');
    expect(slip.bituachLeumi.form102Column).toBe(3);
    expect(slip.bituachLeumi.nationalInsurance + slip.bituachLeumi.health).toBe(0);
    expect(slip.bituachLeumi.employer).toBe(18);
    // 75% of 6,443.85 × 50% = 2,416.44: 3,000 is enough
    expect(warningCodes(slip)).toEqual([]);
    const tooLow = calculatePayslip(salaryMonth(minor, '2026-05', 2000));
    expect(warningCodes(tooLow)).toEqual(['BELOW_MINIMUM_WAGE']);
  });

  it('a man over 67: retirement-age rates', () => {
    const older = {
      id: 'older',
      gender: 'male' as const,
      birthDate: '1959-03-10',
      startDate: '2010-01-01',
    };
    const slip = calculatePayslip(salaryMonth(older, '2026-05', 10000, { funds: { pension } }));
    expect(slip.bituachLeumi.category).toBe('retirementTo70');
    expect(slip.bituachLeumi.form102Column).toBe(3);
    expect([
      slip.bituachLeumi.nationalInsurance,
      slip.bituachLeumi.health,
      slip.bituachLeumi.employer,
    ]).toEqual([165, 368, 478]);
  });

  it('a new tax year starts in January; the Bituach Leumi history carries over', () => {
    const slips = calculateMonths(
      ['2025-11', '2025-12', '2026-01', '2026-02'].map(m => salaryMonth(man, m, 20000)),
    );
    expect(slips[2]!.ytd.taxYear).toBe(2026);
    expect(slips[2]!.ytd.payslips).toBe(1);
    expect(slips[2]!.incomeTax.monthsCounted).toBe(1);
    expect(slips[2]!.ytd.blRecentMonths.map(r => r.month)).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
    ]);
    expect(slips[3]!.ytd.incomeTax).toBe(2 * 2995);
  });

  it('a payslip net is gross less the mandatory deductions', () => {
    const slip = calculatePayslip(
      salaryMonth(man, '2026-05', 20000, { funds: { pension, trainingFund } }),
    );
    const deductions =
      slip.incomeTax.amount +
      slip.bituachLeumi.nationalInsurance +
      slip.bituachLeumi.health +
      slip.pension.employee +
      slip.trainingFund.employee;
    expect(slip.mandatoryDeductions).toBe(deductions);
    expect(slip.netSalary).toBe(slip.gross - deductions);
    expect(slip.employerCost).toBe(20000 + slip.bituachLeumi.employer + 1300 + 1666 + 1500);
    expect(slip.deductions.map(d => d.code)).toEqual([
      'INCOME_TAX',
      'NATIONAL_INSURANCE',
      'HEALTH_INSURANCE',
      'PENSION_EMPLOYEE',
      'TRAINING_FUND_EMPLOYEE',
    ]);
  });

  it('voluntary deductions come off the net to pay', () => {
    const slip = calculatePayslip(
      salaryMonth(man, '2026-05', 20000, { voluntaryDeductions: [{ code: 'LOAN', amount: 1000 }] }),
    );
    expect(slip.netToPay).toBe(slip.netSalary - 1000);
  });

  it('agora rounding', () => {
    // 3,539.50 + 5 × 31% − 544.50 = 2,996.55
    const slip = calculatePayslip(
      salaryMonth(man, '2025-01', 20005, { options: { rounding: 'agora' } }),
    );
    expect(slip.incomeTax.amount).toBe(2996.55);
    // whole shekels: 3,541.05 − 545 = 2,996.05
    expect(calculatePayslip(salaryMonth(man, '2025-01', 20005)).incomeTax.amount).toBe(2996);
  });

  it('a single mid-year payslip without year-to-date state says what it assumed', () => {
    const slip = calculatePayslip(salaryMonth(man, '2025-05', 20000));
    expect(slip.warnings.map(w => w.code)).toEqual(['YTD_MISSING', 'PENSION_MISSING']);
    // four months without income: 20,000 falls in the 10% bracket of five months (5 × 7,010), and
    // only this month's credit points are applied
    expect(slip.incomeTax.monthsCounted).toBe(5);
    expect(slip.incomeTax.amount).toBe(2000 - 545);
  });

  it('a year without rules: an error, or the latest rules with a warning', () => {
    expect(() => calculatePayslip(salaryMonth(man, '2027-01', 20000))).toThrow();
    const slip = calculatePayslip(
      salaryMonth(man, '2027-01', 20000, {
        options: { rules: { allowFallbackToLatestYear: true } },
      }),
    );
    expect(slip.rulesFallbackFromYear).toBe(2026);
    expect(warningCodes(slip)).toContain('RULES_FALLBACK');
  });

  it('rejects invalid input with every problem listed', () => {
    try {
      calculatePayslip({
        employee: { id: '', startDate: '2026-02-30' },
        month: '2026-13',
        payItems: [{ code: 'X', amount: Number.NaN }],
      });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(PayrollInputError);
      expect((error as PayrollInputError).issues.length).toBeGreaterThanOrEqual(3);
    }
    const jan = calculatePayslip(salaryMonth(man, '2026-01', 1000));
    expect(() => calculatePayslip({ ...salaryMonth(man, '2026-01', 1000), ytd: jan.ytd })).toThrow(
      PayrollInputError,
    );
  });
});
