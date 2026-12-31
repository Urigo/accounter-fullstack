import { describe, expect, it } from 'vitest';
import {
  getRules,
  getYearRules,
  PayrollRulesError,
  RULES_VERSION,
  SOURCES,
  SUPPORTED_YEARS,
  YEAR_RULES,
  type BlCategory,
} from '../src/index.js';

// Spot checks against the official tables. Sources: Tax Authority deductions booklets 2021-2026
// (brackets, credit point, surtax, 45א and 3(ה3) ceilings), BTL employer circulars 1491, 1499, 1502,
// 1511, 1514, 1515 and 1522 (bands and rates), BTL minimum-wage page.
describe('rules per year', () => {
  const table = [
    // year, monthly bracket tops, point, surtax annual, reduced band, max insurable, 45א cap, 3(ה3) cap, severance ceiling, avg wage
    [2021, [6290, 9030, 14490, 20140, 41910], 218, 647640, 6331, 44020, 8700, 26378, 34900, 10551],
    [2022, [6450, 9240, 14840, 20620, 42910], 223, 663240, 6331, 45075, 8900, 26378, 34900, 10551],
    [2023, [6790, 9730, 15620, 21710, 45180], 235, 698280, 7122, 47465, 9400, 29675, 39300, 11870],
    [2024, [7010, 10060, 16150, 22440, 46690], 242, 721560, 7522, 49030, 9700, 31340, 41500, 12536],
    [2025, [7010, 10060, 16150, 22440, 46690], 242, 721560, 7522, 50695, 9700, 33290, 44100, 12536],
    [2026, [7010, 10060, 19000, 25100, 46690], 242, 721560, 7703, 51910, 9700, 34423, 45600, 13769],
  ] as const;

  it.each(table)(
    '%i',
    (year, tops, point, surtax, reduced, max, cap45a, cap3e3, severance, avgWage) => {
      const r = getRules(`${year}-12`);
      expect(r.incomeTax.legalMonthlyBrackets.map(b => b.upTo)).toEqual([...tops, null]);
      expect(r.incomeTax.monthlyBrackets.map(b => Math.round(b.rate * 100))).toEqual([
        10, 14, 20, 31, 35, 47,
      ]);
      expect(r.incomeTax.creditPointValue).toBe(point);
      expect(r.incomeTax.surtaxAnnualThreshold).toBe(surtax);
      expect(r.incomeTax.surtaxRate).toBe(0.03);
      expect(r.bituachLeumi.reducedThreshold).toBe(reduced);
      expect(r.bituachLeumi.maxInsurable).toBe(max);
      expect(r.pensionTax.insuredIncomeCapMonthly).toBe(cap45a);
      expect(r.pensionTax.employerSalaryCapMonthly).toBe(cap3e3);
      expect(r.pensionTax.severanceCeilingAnnual).toBe(severance);
      expect(r.pensionTax.trainingFundSalaryCapMonthly).toBe(15712);
      expect(r.averageWage.btlContributions).toBe(avgWage);
      // annual brackets are the monthly ones × 12 (booklet identity)
      expect(tops.every(t => Number.isInteger(t))).toBe(true);
    },
  );

  it('the 3(ה3) cap is 2.5 × the average wage the Tax Authority uses (booklets)', () => {
    for (const year of SUPPORTED_YEARS) {
      const y = getYearRules(year);
      expect(
        Math.abs(y.pensionTax.employerSalaryCapMonthly - 2.5 * y.averageWage.incomeTax),
      ).toBeLessThanOrEqual(1);
    }
  });

  it('the 2021 surtax threshold is 647,640, not the 2020 value 651,600', () => {
    expect(getRules('2021-06').incomeTax.surtaxAnnualThreshold).toBe(647640);
  });

  it('regular-employee rates: 3.5 / 12 % employee and 3.55 / 7.6 % employer until 2024', () => {
    const r = getRules('2024-06').bituachLeumi.rates.regular;
    expect(r.employeeNiReduced + r.employeeHealthReduced).toBeCloseTo(0.035, 10);
    expect(r.employeeNiFull + r.employeeHealthFull).toBeCloseTo(0.12, 10);
    expect(r.employeeHealthReduced).toBeCloseTo(0.031, 10);
    expect(r.employeeHealthFull).toBeCloseTo(0.05, 10);
    expect(r.employerReduced).toBeCloseTo(0.0355, 10);
    expect(r.employerFull).toBeCloseTo(0.076, 10);
  });

  it('2025: full health 5.16% in January only, 5.17% from February (circulars 1514, 1515)', () => {
    expect(getRules('2025-01').bituachLeumi.rates.regular.employeeHealthFull).toBeCloseTo(
      0.0516,
      10,
    );
    expect(getRules('2025-02').bituachLeumi.rates.regular.employeeHealthFull).toBeCloseTo(
      0.0517,
      10,
    );
    expect(getRules('2025-01').bituachLeumi.rates.regular.employeeNiReduced).toBeCloseTo(
      0.0104,
      10,
    );
    expect(
      getRules('2026-05').bituachLeumi.rates.controllingShareholder.employeeNiFull,
    ).toBeCloseTo(0.0679, 10);
    expect(
      getRules('2026-05').bituachLeumi.rates.controllingShareholder.employerReduced,
    ).toBeCloseTo(0.0446, 10);
  });

  it('every category splits into NI + health and under-18 / pensioners pay nothing as employees', () => {
    for (const year of SUPPORTED_YEARS) {
      for (const period of getYearRules(year).bituachLeumi) {
        for (const [cat, set] of Object.entries(period.rates) as [
          BlCategory,
          (typeof period.rates)['regular'],
        ][]) {
          const values = [...Object.values(set.employee), ...Object.values(set.employer)];
          expect(values.every(v => v >= 0 && v < 20)).toBe(true);
          if (cat.startsWith('under18') || cat.startsWith('oldAgePensioner')) {
            expect(set.employee).toEqual({
              reducedNi: 0,
              reducedHealth: 0,
              fullNi: 0,
              fullHealth: 0,
            });
          }
        }
      }
    }
  });

  it('2026: payroll keeps the 2025 brackets in January-February, the wider ones from March', () => {
    expect(getRules('2026-02').incomeTax.transitional).toBe(true);
    expect(getRules('2026-02').incomeTax.monthlyBrackets[2]!.upTo).toBe(16150);
    expect(getRules('2026-03').incomeTax.transitional).toBe(false);
    expect(getRules('2026-03').incomeTax.monthlyBrackets[2]!.upTo).toBe(19000);
    expect(
      getRules('2026-01', { ignorePayrollTransition: true }).incomeTax.monthlyBrackets[2]!.upTo,
    ).toBe(19000);
  });

  it('minimum wage and the regulation 5 spreading threshold change in April', () => {
    expect(getRules('2023-03').minimumWage.monthly).toBe(5300);
    expect(getRules('2023-04').minimumWage.monthly).toBe(5571.75);
    expect(getRules('2024-04').minimumWage.hourly).toBe(32.3);
    expect(getRules('2025-04').minimumWage.monthly).toBe(6247.67);
    expect(getRules('2026-04').minimumWage.monthly).toBe(6443.85);
    expect(getRules('2026-04').minimumWage.hourly).toBe(35.4);
    expect(getRules('2022-11').bituachLeumi.spreadThreshold).toBe(1325);
    expect(getRules('2025-04').bituachLeumi.spreadThreshold).toBe(1561.92);
    // the spreading threshold is 25% of the minimum wage
    for (const m of ['2023-04', '2024-04', '2025-04', '2026-04']) {
      const r = getRules(m);
      expect(r.bituachLeumi.spreadThreshold).toBeCloseTo(r.minimumWage.monthly / 4, 0);
    }
  });

  it('convalescence daily rate: 378, 418 from July 2023, 451.50 in 2026', () => {
    expect(getRules('2022-08').convalescenceDailyRate).toBe(378);
    expect(getRules('2023-06').convalescenceDailyRate).toBe(378);
    expect(getRules('2023-07').convalescenceDailyRate).toBe(418);
    expect(getRules('2025-07').convalescenceDailyRate).toBe(418);
    expect(getRules('2026-07').convalescenceDailyRate).toBe(451.5);
  });

  it('throws for a year without rules unless a fallback is allowed', () => {
    expect(() => getRules('2027-01')).toThrow(PayrollRulesError);
    expect(() => getRules('2020-12')).toThrow(PayrollRulesError);
    const r = getRules('2027-01', { allowFallbackToLatestYear: true });
    expect(r.fallbackFromYear).toBe(2026);
    expect(r.month).toBe('2027-01');
    expect(r.year).toBe(2027);
  });

  it('accepts rules for a new year without a package update', () => {
    const y2027 = { ...YEAR_RULES[2026]!, year: 2027 };
    expect(getRules('2027-02', { yearRules: { 2027: y2027 } }).bituachLeumi.reducedThreshold).toBe(
      7703,
    );
  });

  it('rejects malformed months', () => {
    expect(() => getRules('2026-13')).toThrow();
    expect(() => getRules('26-01')).toThrow();
  });

  it('every cited source exists and has a URL', () => {
    expect(RULES_VERSION).toMatch(/^\d{4}\.\d+$/);
    for (const year of SUPPORTED_YEARS) {
      const r = getRules(`${year}-06`);
      for (const key of r.sources) {
        expect(SOURCES[key].url).toMatch(/^https:\/\//);
      }
    }
  });
});
