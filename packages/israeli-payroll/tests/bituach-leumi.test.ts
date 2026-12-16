import { describe, expect, it } from 'vitest';
import {
  blBands,
  blCategory,
  blContributions,
  calculatePayslip,
  form102Column,
  getRules,
  retirementAge,
} from '../src/index.js';
import { man, salaryMonth } from './helpers.js';

const contrib = (
  month: string,
  insurable: number,
  category: Parameters<typeof blCategory>[0] = {},
  bandOptions = {},
) => {
  const rules = getRules(month);
  const cat = blCategory(category, month);
  return blContributions(
    insurable,
    rules.bituachLeumi.rates[cat],
    blBands({ rules, month, ...bandOptions }),
  );
};

describe('contributions (rounded as payroll software does)', () => {
  it('2026 regular employee, 20,000', () => {
    // health: 7,703 × 3.23% + 12,297 × 5.17% = 884.56; total: 7,703 × 4.27% + 12,297 × 12.17% = 1,825.46
    expect(contrib('2026-05', 20000)).toEqual({
      employeeTotal: 1825,
      health: 885,
      nationalInsurance: 940,
      employer: 1282,
    });
  });

  it('NI is the rounded total less the rounded health', () => {
    for (const wage of [3000, 7703, 9999.99, 14321, 33333, 51910]) {
      const r = contrib('2026-05', wage);
      expect(r.nationalInsurance + r.health).toBe(r.employeeTotal);
    }
  });

  it('2024 regular employee, 10,000 (3.5% / 12% and 3.55% / 7.6%)', () => {
    expect(contrib('2024-05', 10000)).toEqual({
      employeeTotal: 561,
      health: 357,
      nationalInsurance: 204,
      employer: 455,
    });
  });

  it('2026 controlling shareholder, 20,000: no unemployment insurance', () => {
    expect(contrib('2026-05', 20000, { controllingShareholder: true })).toEqual({
      employeeTotal: 1798,
      health: 885,
      nationalInsurance: 913,
      employer: 1251,
    });
  });

  it('income above the maximum insurable is not insured', () => {
    expect(contrib('2026-05', 60000)).toEqual(contrib('2026-05', 51910));
    expect(contrib('2026-05', 60000)).toEqual({
      employeeTotal: 5709,
      health: 2534,
      nationalInsurance: 3175,
      employer: 3707,
    });
  });

  it('health 5.16% in January 2025, 5.17% from February', () => {
    expect(contrib('2025-01', 20000).health).toBe(887);
    expect(contrib('2025-02', 20000).health).toBe(888);
  });

  it('every year: reduced band only up to the threshold', () => {
    for (const month of ['2021-06', '2022-06', '2023-06', '2024-06', '2025-06', '2026-06']) {
      const rules = getRules(month);
      const r = rules.bituachLeumi.rates.regular;
      const low = contrib(month, rules.bituachLeumi.reducedThreshold);
      expect(low.employeeTotal).toBe(
        Math.round(
          rules.bituachLeumi.reducedThreshold * (r.employeeNiReduced + r.employeeHealthReduced),
        ),
      );
    }
  });
});

describe('bands', () => {
  it('no employee reduced band when another employer applies it; the employer keeps it', () => {
    const r = contrib('2026-05', 10000, {}, { noReducedBand: true });
    expect(r.health).toBe(517);
    expect(r.employeeTotal).toBe(1217);
    expect(r.employer).toBe(522);
    const strict = contrib(
      '2026-05',
      10000,
      {},
      { noReducedBand: true, employerKeepsReducedBand: false },
    );
    expect(strict.employer).toBe(760);
  });

  it('the reduced band applies in full in a partial month, unless prorating is asked for', () => {
    const rules = getRules('2026-04');
    expect(
      blBands({ rules, month: '2026-04', startDate: '2026-04-16' }).employeeReducedThreshold,
    ).toBe(7703);
    const bands = blBands({
      rules,
      month: '2026-04',
      startDate: '2026-04-16',
      prorateInPartialMonth: true,
    });
    expect(bands.employeeReducedThreshold).toBeCloseTo(3851.5, 6);
    const r = blContributions(5000, rules.bituachLeumi.rates.regular, bands);
    expect(r).toEqual({
      employeeTotal: 304,
      health: 184,
      nationalInsurance: 120,
      employer: Math.round(3851.5 * 0.0451 + 1148.5 * 0.076),
    });
    // leaving mid-month too
    expect(
      blBands({
        rules,
        month: '2026-04',
        startDate: '2020-01-01',
        endDate: '2026-04-10',
        prorateInPartialMonth: true,
      }).employeeReducedThreshold,
    ).toBeCloseTo((7703 * 10) / 30, 6);
  });
});

describe('age categories', () => {
  it('under 18: no employee NI or health; adult rates from the month they turn 18', () => {
    const minor = { birthDate: '2008-09-20', gender: 'male' as const };
    expect(blCategory(minor, '2026-08')).toBe('under18');
    expect(blCategory(minor, '2026-09')).toBe('regular');
    expect(blCategory(minor, '2026-09', 'monthAfter')).toBe('under18');
    expect(blCategory(minor, '2026-10', 'monthAfter')).toBe('regular');
    const r = contrib('2026-08', 5000, minor);
    // employer only: 0.61% in the reduced band
    expect(r).toEqual({ employeeTotal: 0, health: 0, nationalInsurance: 0, employer: 31 });
    expect(blCategory({ ...minor, controllingShareholder: true }, '2026-08')).toBe(
      'under18ControllingShareholder',
    );
  });

  it('men reach retirement age at 67', () => {
    const older = { birthDate: '1959-03-10', gender: 'male' as const };
    expect(blCategory(older, '2026-02')).toBe('regular');
    expect(blCategory(older, '2026-03')).toBe('retirementTo70');
    // 10,000 in 2026: employee 3.93% / 10.03%, health 3.23% / 5.17%, employer 4.13% / 6.96%
    expect(contrib('2026-03', 10000, older)).toEqual({
      employeeTotal: 533,
      health: 368,
      nationalInsurance: 165,
      employer: 478,
    });
    expect(blCategory({ ...older, receivesOldAgePension: true }, '2026-03')).toBe(
      'oldAgePensioner',
    );
    expect(blCategory({ ...older, controllingShareholder: true }, '2026-03')).toBe(
      'controllingShareholderRetirementTo70',
    );
    expect(blCategory({ birthDate: '1955-01-01', gender: 'male' }, '2026-03')).toBe(
      'oldAgePensioner',
    );
  });

  it("women's retirement age by birth date (BTL circular 1544)", () => {
    expect(retirementAge('female', '1944-01-15')).toEqual({ years: 60, months: 0 });
    expect(retirementAge('female', '1945-06-01')).toEqual({ years: 61, months: 0 });
    expect(retirementAge('female', '1959-12-31')).toEqual({ years: 62, months: 0 });
    expect(retirementAge('female', '1960-05-01')).toEqual({ years: 62, months: 4 });
    expect(retirementAge('female', '1963-03-01')).toEqual({ years: 63, months: 3 });
    expect(retirementAge('female', '1965-07-01')).toEqual({ years: 63, months: 9 });
    expect(retirementAge('female', '1970-01-01')).toEqual({ years: 65, months: 0 });
    expect(retirementAge('male', '1970-01-01')).toEqual({ years: 67, months: 0 });
  });

  it('a woman between her retirement age and 67 has her own rates', () => {
    // born 1.3.1963: 63 + 3 months on 1.6.2026 (the circular's own example)
    const w = { birthDate: '1963-03-01', gender: 'female' as const };
    expect(blCategory(w, '2026-05')).toBe('regular');
    expect(blCategory(w, '2026-06')).toBe('womanRetirementTo67');
    const rules = getRules('2026-06').bituachLeumi.rates.womanRetirementTo67;
    expect(rules.employeeNiFull + rules.employeeHealthFull).toBeCloseTo(0.1024, 10);
    expect(rules.employerFull).toBeCloseTo(0.0712, 10);
  });

  it('Form 102 columns', () => {
    expect(form102Column('regular')).toBe(1);
    expect(form102Column('controllingShareholder')).toBe(2);
    expect(form102Column('under18')).toBe(3);
    expect(form102Column('retirementTo70')).toBe(3);
  });
});

describe('in the payslip', () => {
  it('uses the employee category and bands', () => {
    const slip = calculatePayslip(
      salaryMonth({ ...man, controllingShareholder: true }, '2026-05', 20000),
    );
    expect(slip.bituachLeumi.category).toBe('controllingShareholder');
    expect(slip.bituachLeumi.form102Column).toBe(2);
    expect(slip.bituachLeumi.nationalInsurance).toBe(913);
    expect(slip.bituachLeumi.health).toBe(885);
    expect(slip.bituachLeumi.employer).toBe(1251);
  });

  it('a joiner in the middle of the month gets the full band', () => {
    const slip = calculatePayslip(
      salaryMonth({ ...man, startDate: '2026-04-16' }, '2026-04', 5000),
    );
    expect(slip.bituachLeumi.employeeReducedThreshold).toBe(7703);
    expect(slip.bituachLeumi.health).toBe(162);
    const prorated = calculatePayslip(
      salaryMonth({ ...man, startDate: '2026-04-16' }, '2026-04', 5000, {
        options: { prorateReducedBandInPartialMonth: true },
      }),
    );
    expect(prorated.bituachLeumi.employeeReducedThreshold).toBe(3851.5);
    expect(prorated.bituachLeumi.health).toBe(184);
  });

  it('noReducedBand in the payslip', () => {
    const slip = calculatePayslip(
      salaryMonth(man, '2026-05', 10000, { bituachLeumi: { noReducedBand: true } }),
    );
    expect(slip.bituachLeumi.nationalInsurance + slip.bituachLeumi.health).toBe(1217);
  });
});
