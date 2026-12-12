import { describe, expect, it } from 'vitest';
import {
  bracketTax,
  calculateMonths,
  calculatePayslip,
  cumulativeIncomeTax,
  eligibleTownCredit,
  fixedRateIncomeTax,
  getRules,
  marginalRate,
  pensionCredit,
  scaleBrackets,
  surtax,
} from '../src/index.js';
import { man, months, pension, salaryMonth } from './helpers.js';

describe('brackets', () => {
  it('taxes each slice at its rate (2025 monthly table)', () => {
    const b = getRules('2025-06').incomeTax.monthlyBrackets;
    // 7,010 × 10% + 3,050 × 14% + 6,090 × 20% + 3,850 × 31% = 701 + 427 + 1,218 + 1,193.5
    expect(bracketTax(20000, b)).toBeCloseTo(3539.5, 6);
    expect(bracketTax(0, b)).toBe(0);
    expect(bracketTax(7010, b)).toBeCloseTo(701, 6);
    // top bracket: 47% above 46,690
    expect(bracketTax(50000, b) - bracketTax(46690, b)).toBeCloseTo(3310 * 0.47, 6);
    expect(marginalRate(20000, b)).toBe(0.31);
    expect(marginalRate(100000, b)).toBe(0.47);
  });

  it('2026 law brackets: 20% up to 19,000 and 31% up to 25,100 (law of 31.3.2026)', () => {
    const b = getRules('2026-06').incomeTax.monthlyBrackets;
    // 701 + 427 + 8,940 × 20% + 1,000 × 31% = 3,226
    expect(bracketTax(20000, b)).toBeCloseTo(3226, 6);
  });

  it('cumulative brackets are the monthly ones × months', () => {
    const b = getRules('2025-06').incomeTax.monthlyBrackets;
    expect(scaleBrackets(b, 12).map(x => x.upTo)).toEqual([
      84120,
      120720,
      193800,
      269280,
      560280,
      null,
    ]);
    expect(bracketTax(240000, scaleBrackets(b, 12))).toBeCloseTo(12 * 3539.5, 6);
  });
});

describe('credits', () => {
  it('section 45א: 35% of deposits up to 7% of the insured income, capped at 9,700 a month (2026)', () => {
    const rules = getRules('2026-06');
    // 6% of 20,000 = 1,200, limited to 7% × 9,700 = 679; 35% = 237.65 (the booklet's maximum credit)
    expect(
      pensionCredit({ rules, months: 1, employeeDeposits: 1200, pensionableWage: 20000 }),
    ).toBeCloseTo(237.65, 6);
    expect(
      pensionCredit({ rules, months: 12, employeeDeposits: 14400, pensionableWage: 240000 }),
    ).toBeCloseTo(12 * 237.65, 6);
    // a low wage: 6% of 5,000 = 300 < 7% × 5,000 = 350
    expect(
      pensionCredit({ rules, months: 1, employeeDeposits: 300, pensionableWage: 5000 }),
    ).toBeCloseTo(105, 6);
  });

  it('eligible town: a percentage of income up to the annual ceiling prorated to the months', () => {
    expect(
      eligibleTownCredit({ income: 20000, months: 1, ratePct: 10, annualIncomeCeiling: 180000 }),
    ).toBeCloseTo(1500, 6);
    expect(
      eligibleTownCredit({ income: 10000, months: 1, ratePct: 10, annualIncomeCeiling: 180000 }),
    ).toBeCloseTo(1000, 6);
  });
});

describe('surtax', () => {
  it('3% of the income above the annual threshold × months / 12', () => {
    const rules = getRules('2024-12');
    expect(surtax(960000, rules, 12)).toBeCloseTo(0.03 * (960000 - 721560), 6);
    expect(surtax(80000, rules, 1)).toBeCloseTo(0.03 * (80000 - 60130), 6);
    expect(surtax(60000, rules, 1)).toBe(0);
  });

  it('a December bonus triggers surtax for the whole year in December only', () => {
    const inputs = months(2024).map(m =>
      salaryMonth(
        man,
        m,
        50000,
        m === '2024-12'
          ? {
              payItems: [
                { code: 'BASE_SALARY', amount: 50000 },
                { code: 'BONUS', amount: 200000 },
              ],
            }
          : {},
      ),
    );
    const slips = calculateMonths(inputs);
    expect(slips.slice(0, 11).every(s => s.incomeTax.surtax === 0)).toBe(true);
    // annual income 800,000: 3% × (800,000 − 721,560) = 2,353.20
    expect(slips[11]!.incomeTax.surtax).toBeCloseTo(2353.2, 2);
    const total = slips.reduce((a, s) => a + s.incomeTax.amount, 0);
    const b12 = scaleBrackets(getRules('2024-12').incomeTax.monthlyBrackets, 12);
    expect(total).toBe(Math.round(bracketTax(800000, b12) - 12 * 2.25 * 242 + 2353.2));
  });
});

describe('cumulative method', () => {
  it('month tax = year-to-date liability − tax already withheld', () => {
    const rules = getRules('2025-03');
    const r = cumulativeIncomeTax({
      rules,
      months: 3,
      taxableIncome: 60000,
      personalCredit: 3 * 2.25 * 242,
      pensionCredit: 0,
      taxWithheldBefore: 2 * 2995,
    });
    expect(r.ytdTax).toBe(Math.round(3 * 3539.5 - 3 * 544.5));
    expect(r.monthTax).toBe(r.ytdTax - 5990);
  });

  it('rounds the year-to-date credits before they come off, as payslips print them', () => {
    const r = cumulativeIncomeTax({
      rules: getRules('2025-01'),
      months: 1,
      taxableIncome: 20001,
      personalCredit: 2.25 * 242,
      pensionCredit: 237.65,
      taxWithheldBefore: 0,
    });
    // 3,539.81 − 545 − 238 = 2,756.81 → 2,757 (with the credits unrounded: 2,757.66 → 2,758)
    expect(r.ytdTax).toBe(2757);
  });

  it('2026: January-February on the old brackets, March refunds them, the year equals the annual liability', () => {
    const slips = calculateMonths(months(2026).map(m => salaryMonth(man, m, 20000)));
    const tax = slips.map(s => s.incomeTax.amount);
    // 3,539.5 − 2.25 × 242 = 2,995 on the 2025 brackets
    expect(tax[0]).toBe(2995);
    expect(tax[1]).toBe(2995);
    // March: 3 × 3,226 − 1,634 (3 × 544.5, rounded) = 8,044, less 5,990 withheld
    expect(tax[2]).toBe(2054);
    // April: 4 × 3,226 − 2,178 = 10,726, less 8,044
    expect(tax[3]).toBe(2682);
    // the year: 12 × (3,226 − 544.5) = 32,178
    expect(tax.reduce((a, b) => a + b, 0)).toBe(32178);
    expect(slips[11]!.ytd.incomeTax).toBe(32178);
  });

  it('counts the months from the month employment started in the year', () => {
    const joiner = { ...man, id: 'joiner', startDate: '2026-07-01' };
    const slip = calculatePayslip(salaryMonth(joiner, '2026-07', 30000));
    expect(slip.incomeTax.monthsCounted).toBe(1);
    // 701 + 427 + 1,788 + 6,100 × 31% + 4,900 × 35% = 6,522; − 545 (544.5 rounded) = 5,977
    expect(slip.incomeTax.amount).toBe(5977);
    const aug = calculatePayslip({ ...salaryMonth(joiner, '2026-08', 30000), ytd: slip.ytd });
    expect(aug.incomeTax.monthsCounted).toBe(2);
    expect(aug.incomeTax.amount).toBe(2 * 6522 - 1089 - 5977);
  });

  it('a raise mid-year is taxed so that the year equals the liability on the annual income', () => {
    const salaries = [
      12000, 12000, 12000, 12000, 18000, 18000, 18000, 18000, 18000, 25000, 25000, 25000,
    ];
    for (const year of [2021, 2022, 2023, 2024, 2025]) {
      const slips = calculateMonths(months(year).map((m, i) => salaryMonth(man, m, salaries[i]!)));
      const rules = getRules(`${year}-12`);
      const annual = salaries.reduce((a, b) => a + b, 0);
      const liability = Math.round(
        bracketTax(annual, scaleBrackets(rules.incomeTax.monthlyBrackets, 12)) -
          12 * 2.25 * rules.incomeTax.creditPointValue,
      );
      expect(
        slips.reduce((a, s) => a + s.incomeTax.amount, 0),
        String(year),
      ).toBe(liability);
    }
  });

  it('income below the credits gives no tax and no negative year total', () => {
    const slips = calculateMonths(months(2025, 1, 3).map(m => salaryMonth(man, m, 4000)));
    expect(slips.every(s => s.incomeTax.amount === 0)).toBe(true);
  });

  it('a lower month after high ones refunds through the cumulative method', () => {
    const slips = calculateMonths([
      salaryMonth(man, '2025-01', 30000),
      salaryMonth(man, '2025-02', 30000),
      salaryMonth(man, '2025-03', 0, { payItems: [] }),
    ]);
    expect(slips[2]!.incomeTax.amount).toBeLessThan(0);
    const rules = getRules('2025-03');
    const liability = Math.round(
      bracketTax(60000, scaleBrackets(rules.incomeTax.monthlyBrackets, 3)) - 3 * 544.5,
    );
    expect(slips.reduce((a, s) => a + s.incomeTax.amount, 0)).toBe(liability);
  });

  it('pension credit accumulates over the year (2026, 20,000 at 6%)', () => {
    const slips = calculateMonths(
      months(2026, 4, 6).map(m =>
        salaryMonth({ ...man, startDate: '2026-04-01' }, m, 20000, { funds: { pension } }),
      ),
    );
    expect(slips[0]!.incomeTax.pensionCredit).toBeCloseTo(237.65, 2);
    expect(slips[2]!.incomeTax.pensionCredit).toBeCloseTo(3 * 237.65, 2);
    // 3 × 3,226 − 1,634 (3 × 544.5) − 713 (3 × 237.65), the credits rounded
    expect(slips.reduce((a, s) => a + s.incomeTax.amount, 0)).toBe(3 * 3226 - 1634 - 713);
  });
});

describe('other methods', () => {
  it('monthly (non-cumulative) method ignores earlier months', () => {
    const slips = calculateMonths(
      [salaryMonth(man, '2025-01', 30000), salaryMonth(man, '2025-02', 10000)].map(i => ({
        ...i,
        options: { taxMethod: 'monthly' },
      })),
    );
    // 10,000: 701 + 2,990 × 14% = 1,119.6 − 544.5 = 575.1
    expect(slips[1]!.incomeTax.amount).toBe(575);
    expect(slips[1]!.incomeTax.method).toBe('monthly');
  });

  it('fixed rate from a coordination certificate, and the 47% maximum rate', () => {
    const rules = getRules('2025-06');
    expect(fixedRateIncomeTax(10000, 20, rules).monthTax).toBe(2000);
    // 47% of 70,000 + 3% × (70,000 − 60,130)
    expect(fixedRateIncomeTax(70000, 47, rules).monthTax).toBe(Math.round(32900 + 296.1));
    const slip = calculatePayslip(
      salaryMonth(man, '2025-06', 10000, {
        creditPoints: undefined,
        taxCoordination: { kind: 'maximumRate' },
      }),
    );
    expect(slip.incomeTax.amount).toBe(4700);
    expect(slip.incomeTax.method).toBe('maximumRate');
    expect(slip.warnings.map(w => w.code)).not.toContain('NO_CREDIT_POINTS');
  });

  it('tax coordination: the other salary joins the base and its tax is credited', () => {
    const slip = calculatePayslip(
      salaryMonth(man, '2025-01', 10000, {
        taxCoordination: {
          kind: 'combined',
          otherEmployerTaxableIncome: 10000,
          otherEmployerTaxWithheld: 1000,
        },
      }),
    );
    // brackets on 20,000 = 3,539.5; − 544.5 − 1,000 = 1,995
    expect(slip.incomeTax.amount).toBe(1995);
    expect(slip.taxableIncome).toBe(10000);
    expect(slip.ytd.coordinationIncome).toBe(10000);
  });

  it('eligible town credit in the payslip', () => {
    const slip = calculatePayslip(
      salaryMonth(man, '2025-01', 20000, {
        eligibleTown: { ratePct: 10, annualIncomeCeiling: 180000 },
      }),
    );
    expect(slip.incomeTax.amount).toBe(Math.round(3539.5 - 544.5 - 1500));
    expect(slip.incomeTax.otherCredits).toBe(1500);
  });

  it('reserve-duty pay is taxed but not in the printed taxable income', () => {
    const slip = calculatePayslip(
      salaryMonth(man, '2025-01', 10000, {
        payItems: [
          { code: 'BASE_SALARY', amount: 10000 },
          { code: 'RESERVE_DUTY_PAY', amount: 5000 },
        ],
      }),
    );
    expect(slip.taxableIncome).toBe(10000);
    expect(slip.reserveDutyPay).toBe(5000);
    // tax on 15,000: 701 + 427 + 988 = 2,116; − 545 (544.5 rounded)
    expect(slip.incomeTax.amount).toBe(1571);
    // and insurable
    expect(slip.insurableIncome).toBe(15000);
    expect(slip.gross).toBe(15000);
  });

  it('an explicit tax override is used as is', () => {
    const slip = calculatePayslip(
      salaryMonth(man, '2025-01', 10000, { overrides: { incomeTax: 123 } }),
    );
    expect(slip.incomeTax.amount).toBe(123);
    expect(slip.incomeTax.method).toBe('override');
    expect(slip.ytd.incomeTax).toBe(123);
  });
});
