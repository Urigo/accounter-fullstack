import { describe, expect, it } from 'vitest';
import type { TaxIncentiveRegimeProto } from '../../types.js';
import { checkTaxRateConsistency, TAX_RATE_CONSISTENCY_RULES } from '../tax-rate-consistency.helper.js';
import { taxIncentivesForYear } from '../tax-incentives.helper.js';

const YEAR = 2024;

function incentives(...rows: Array<Partial<TaxIncentiveRegimeProto>>) {
  return taxIncentivesForYear(
    rows.map(row => ({
      id: 'r',
      ownerId: 'o',
      regime: 'PREFERRED_ENTERPRISE',
      isIndustrial: false,
      developmentArea: null,
      fromYear: 2020,
      toYear: null,
      electionYear: null,
      form908FiledOn: null,
      noticeDate: null,
      taxRulingReference: null,
      ...row,
    })),
    YEAR,
  );
}

const check = (taxRatePercent: number, regularTaxRatePercent: number, ...rows: Array<Partial<TaxIncentiveRegimeProto>>) =>
  checkTaxRateConsistency({
    year: YEAR,
    taxRatePercent,
    regularTaxRatePercent,
    incentives: incentives(...rows),
  });

describe('checkTaxRateConsistency', () => {
  it('is silent without a regime at the regular rate', () => {
    expect(check(23, 23)).toEqual([]);
  });

  it('is silent when a regime and a reduced rate agree', () => {
    expect(check(16, 23, {})).toEqual([]);
  });

  it('flags a regime with a statutory rate when the tax rate is the regular one', () => {
    const findings = check(23, 23, {});
    expect(findings.map(f => f.ruleId)).toEqual([TAX_RATE_CONSISTENCY_RULES.regimeWithRegularRate]);
    expect(findings[0].message).toContain('preferred enterprise');
    expect(findings[0].message).toContain('16%');
    expect(findings[0].message).toContain('23%');
  });

  it('lists every statutory rate of overlapping regimes', () => {
    const [finding] = check(23, 23, {}, { regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' });
    expect(finding.message).toContain('12% / 16%');
  });

  it('does not flag a legacy regime (no statutory rate) at the regular rate', () => {
    expect(check(23, 23, { regime: 'BENEFITED_ENTERPRISE' })).toEqual([]);
  });

  it('flags a reduced rate with no active regime', () => {
    const findings = check(16, 23);
    expect(findings.map(f => f.ruleId)).toEqual([TAX_RATE_CONSISTENCY_RULES.reducedRateWithoutRegime]);
    expect(findings[0].message).toContain('16%');
  });

  it('flags a reduced rate when the only regime is not active that year', () => {
    expect(check(16, 23, { fromYear: 2010, toYear: 2020 }).map(f => f.ruleId)).toEqual([
      TAX_RATE_CONSISTENCY_RULES.reducedRateWithoutRegime,
    ]);
  });

  it('accepts a reduced rate under a legacy regime', () => {
    expect(check(12.5, 23, { regime: 'APPROVED_ENTERPRISE' })).toEqual([]);
  });

  it('treats rates equal up to floating point noise as equal', () => {
    expect(check(0.23 * 100, 23)).toEqual([]);
    expect(check(0.16 * 100, 0.23 * 100, {})).toEqual([]);
  });

  it('does not compare a reduced rate with the statutory one', () => {
    expect(check(10, 23, {})).toEqual([]);
  });
});
