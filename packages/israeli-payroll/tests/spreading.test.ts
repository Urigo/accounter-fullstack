import { describe, expect, it } from 'vitest';
import {
  addMonths,
  buildForm102,
  calculateMonths,
  calculatePayslip,
  spreadAdditionalPayment,
  type BlMonthRecord,
  type PayslipInput,
} from '../src/index.js';
import { man, months, salaryMonth } from './helpers.js';

const history = (month: string, count: number, insurableIncome: number): BlMonthRecord[] =>
  Array.from({ length: count }, (_, i) => ({ month: addMonths(month, -(i + 1)), insurableIncome }));

// BTL regulation 5 (NI Payment of Contributions Regulations, as amended from 1.6.2014; BTL circular on
// spreading): an additional payment of at least 25% of the minimum wage is divided by 12 and added to
// the payment month and the 11 months before it, or by the number of months worked if fewer.
describe('regulation 5 spreading', () => {
  const spread = (
    amount: number,
    prior: BlMonthRecord[],
    method: 'regulation5' | 'fillToMax' = 'regulation5',
  ) =>
    spreadAdditionalPayment({
      amount,
      month: '2026-06',
      method,
      spreadThreshold: 1561.92,
      priorMonths: prior,
      currentRegularInsurable: 50000,
      currentMaxInsurable: 51910,
    });

  it('divides by 12 over the payment month and the 11 before it, across years', () => {
    const a = spread(12000, history('2026-06', 11, 10000));
    expect(a).toHaveLength(12);
    expect(a.every(x => x.amount === 1000)).toBe(true);
    expect(a.map(x => x.month)).toContain('2025-07');
    expect(a.map(x => x.month)).not.toContain('2025-06');
  });

  it('divides by the months worked when there are fewer', () => {
    const a = spread(12000, history('2026-06', 3, 10000));
    expect(a).toHaveLength(4);
    expect(a.every(x => x.amount === 3000)).toBe(true);
  });

  it('skips months not worked and months more than 11 back', () => {
    const prior = [...history('2026-06', 11, 10000), { month: '2025-01', insurableIncome: 10000 }];
    prior[0]!.worked = false;
    const a = spread(10000, prior);
    expect(a).toHaveLength(11);
    expect(a.map(x => x.month)).not.toContain('2026-05');
  });

  it('a payment below 25% of the minimum wage stays in the payment month', () => {
    expect(spread(1500, history('2026-06', 11, 10000))).toEqual([
      { month: '2026-06', amount: 1500 },
    ]);
  });

  it('fillToMax: the payment month to its maximum, then earlier months of the same year', () => {
    const a = spread(10000, history('2026-06', 11, 50000), 'fillToMax');
    expect(a).toEqual([
      { month: '2026-06', amount: 1910 },
      { month: '2026-05', amount: 1910 },
      { month: '2026-04', amount: 1910 },
      { month: '2026-03', amount: 1910 },
      { month: '2026-02', amount: 1910 },
      { month: '2026-01', amount: 450 },
    ]);
  });
});

describe('spreading in the payslip', () => {
  const bonusMonth = (extra: Partial<PayslipInput> = {}) =>
    salaryMonth(man, '2026-06', 50000, {
      payItems: [
        { code: 'BASE_SALARY', amount: 50000 },
        { code: 'BONUS', amount: 60000 },
      ],
      ...extra,
    });

  it('a high earner pays contributions on the parts that fit under earlier months’ maximum', () => {
    const slip = calculatePayslip(
      bonusMonth({ bituachLeumi: { priorMonths: history('2026-06', 11, 50000) } }),
    );
    // share 5,000: 2025-07..12 capped at 50,695 (+695 each), 2026-01..05 at 51,910 (+1,910 each),
    // 13,720 more insured at 12.17% / 5.17% / 7.6%, plus this month capped at 51,910
    expect(slip.bituachLeumi.insurableThisMonth).toBe(55000);
    expect(slip.bituachLeumi.attributions).toHaveLength(11);
    expect(slip.bituachLeumi.health).toBe(3244);
    expect(slip.bituachLeumi.nationalInsurance).toBe(7379 - 3244);
    expect(slip.bituachLeumi.employer).toBe(4750);
    expect(slip.insurableIncome).toBe(110000);

    const unspread = calculatePayslip(bonusMonth({ options: { blSpreading: 'none' } }));
    expect(unspread.bituachLeumi.health).toBe(2534);
    expect(unspread.bituachLeumi.employer).toBe(3707);
  });

  it('assumes the regular wage for earlier months when no history is given, and says so', () => {
    const slip = calculatePayslip(bonusMonth());
    expect(slip.warnings.map(w => w.code)).toContain('BL_HISTORY_ASSUMED');
    expect(slip.bituachLeumi.attributions).toHaveLength(11);
  });

  it('uses the history carried in the year-to-date state', () => {
    const inputs = months(2026).map(m =>
      m === '2026-12'
        ? salaryMonth(man, m, 20000, {
            payItems: [
              { code: 'BASE_SALARY', amount: 20000 },
              { code: 'BONUS', amount: 24000 },
            ],
          })
        : salaryMonth(man, m, 20000),
    );
    const slips = calculateMonths(inputs);
    const dec = slips[11]!;
    expect(dec.warnings.map(w => w.code)).not.toContain('BL_HISTORY_ASSUMED');
    expect(dec.bituachLeumi.attributions.map(a => a.month)).toEqual(months(2026, 1, 11).reverse());
    expect(dec.bituachLeumi.insurableThisMonth).toBe(22000);
    // all in the full band at the same rates: the same total as without spreading
    const unspread = calculatePayslip({
      ...inputs[11]!,
      ytd: slips[10]!.ytd,
      options: { blSpreading: 'none' },
    });
    expect(dec.bituachLeumi.nationalInsurance + dec.bituachLeumi.health).toBe(
      unspread.bituachLeumi.nationalInsurance + unspread.bituachLeumi.health,
    );
    // the history keeps 11 months for the next payment, with the attributed shares added
    expect(dec.ytd.blRecentMonths.find(r => r.month === '2026-11')!.insurableIncome).toBe(22000);
    expect(dec.ytd.blRecentMonths.map(r => r.month)[0]).toBe('2026-02');
  });

  it('wage differences with the months they belong to are attributed to those months', () => {
    const slip = calculatePayslip(
      salaryMonth(man, '2026-06', 10000, {
        payItems: [
          { code: 'BASE_SALARY', amount: 10000 },
          { code: 'WAGE_DIFFERENCES', amount: 3000, relatesTo: ['2026-03', '2026-04', '2026-05'] },
        ],
        bituachLeumi: { priorMonths: history('2026-06', 5, 10000) },
      }),
    );
    expect(slip.bituachLeumi.attributions).toEqual([
      { month: '2026-03', amount: 1000 },
      { month: '2026-04', amount: 1000 },
      { month: '2026-05', amount: 1000 },
    ]);
    expect(slip.bituachLeumi.insurableThisMonth).toBe(10000);
  });

  it('Form 102 reports the bonus on its own (code 03), with the contributions on its spread parts', () => {
    const slip = calculatePayslip(
      bonusMonth({ bituachLeumi: { priorMonths: history('2026-06', 11, 50000) } }),
    );
    const form = buildForm102('2026-06', [slip]);
    expect(form.bituachLeumi.regular.totalWages).toBe(50000);
    expect(form.additionalPayments.regular.totalWages).toBe(60000);
    expect(form.additionalPayments.regular.employeeCount).toBe(1);
    const both =
      form.bituachLeumi.regular.contributions + form.additionalPayments.regular.contributions;
    expect(Math.abs(both - Math.round(7378.634 + 4749.8573))).toBeLessThanOrEqual(1);
    expect(form.bituachLeumi.totalContributions).toBe(both);
  });

  it('an additional payment in the reduced band is reported in the code 03 band', () => {
    const slip = calculatePayslip(
      salaryMonth(man, '2026-06', 5000, {
        payItems: [
          { code: 'BASE_SALARY', amount: 5000 },
          { code: 'CONVALESCENCE', amount: 2000 },
        ],
        bituachLeumi: { priorMonths: history('2026-06', 11, 5000) },
      }),
    );
    const form = buildForm102('2026-06', [slip]);
    expect(form.bituachLeumi.regular.totalWages).toBe(5000);
    expect(form.bituachLeumi.regular.wagesInReducedBand).toBe(5000);
    // spread over 12 months of 5,000: every share is in the reduced band
    expect(form.additionalPayments.regular.totalWages).toBe(2000);
    expect(form.additionalPayments.regular.wagesInReducedBand).toBeCloseTo(2000, 2);
    // 2026 reduced rates: employee 1.04% + 3.23% health, employer 4.51%
    expect(form.additionalPayments.regular.health).toBe(Math.round(2000 * 0.0323));
    expect(form.additionalPayments.regular.contributions).toBe(
      Math.round(2000 * (0.0104 + 0.0323 + 0.0451)),
    );
  });

  it('a payslip computed before the split keeps everything in the regular report', () => {
    const slip = calculatePayslip(
      bonusMonth({ bituachLeumi: { priorMonths: history('2026-06', 11, 50000) } }),
    );
    const {
      insurableRegular: _r,
      additionalPayments: _a,
      additionalReducedBandWages: _w,
      additionalContributions: _c,
      additionalHealth: _h,
      ...older
    } = slip.bituachLeumi;
    const form = buildForm102('2026-06', [{ ...slip, bituachLeumi: older }]);
    expect(form.bituachLeumi.regular.totalWages).toBe(110000);
    expect(form.bituachLeumi.regular.contributions).toBe(Math.round(7378.634 + 4749.8573));
    expect(form.additionalPayments.regular.employeeCount).toBe(0);
  });
});

describe('convalescence pay and holiday gifts', () => {
  const year = (extra: { code: string; amount: number }) =>
    calculateMonths(
      months(2025, 1, 12).map((m, i) =>
        salaryMonth(man, m, 10000, {
          payItems: [{ code: 'BASE_SALARY', amount: 10000 }, ...(i === 11 ? [extra] : [])],
        }),
      ),
    );

  it('convalescence pay is an additional payment: spread over the year under regulation 5', () => {
    const december = year({ code: 'CONVALESCENCE', amount: 2400 })[11]!;
    expect(december.insurableIncome).toBe(12400);
    expect(december.bituachLeumi.insurableThisMonth).toBe(10200);
    expect(december.bituachLeumi.attributions).toHaveLength(11);
    expect(december.bituachLeumi.attributions.every(a => a.amount === 200)).toBe(true);
  });

  it('a holiday gift stays in the month it is paid', () => {
    const december = year({ code: 'HOLIDAY_GIFT', amount: 2400 })[11]!;
    expect(december.bituachLeumi.insurableThisMonth).toBe(12400);
    expect(december.bituachLeumi.attributions).toHaveLength(0);
  });
});
