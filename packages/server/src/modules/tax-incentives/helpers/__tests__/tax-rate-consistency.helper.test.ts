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
      areaAShare: null,
      fromYear: 2020,
      toYear: null,
      electionYear: null,
      form908FiledOn: null,
      noticeDate: null,
      taxRulingReference: null,
      approvalStatus: null,
      approvalAuthority: null,
      approvalDate: null,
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

  it('accepts any of several statutory rates, not just the lowest', () => {
    expect(check(16, 23, {}, { regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })).toEqual([]);
    expect(check(12, 23, {}, { regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })).toEqual([]);
  });

  it('softens the regular-rate message for a technology regime only', () => {
    const [technology] = check(23, 23, { regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' });
    expect(technology.ruleId).toBe(TAX_RATE_CONSISTENCY_RULES.regimeWithRegularRate);
    expect(technology.message).toContain('only to preferred technology income');
    expect(technology.message).toContain('can be legitimate');
    const [preferred] = check(23, 23, {});
    expect(preferred.message).not.toContain('technology income');
    const [mixed] = check(23, 23, {}, { regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' });
    expect(mixed.message).not.toContain('technology income');
  });

  describe('a distributed enterprise', () => {
    const distributed = {
      regime: 'PREFERRED_ENTERPRISE',
      developmentArea: 'DISTRIBUTED',
      areaAShare: 30,
    } as const;

    it('accepts either of its two statutory rates', () => {
      expect(check(16, 23, distributed)).toEqual([]);
      expect(check(7.5, 23, distributed)).toEqual([]);
    });

    it('accepts a blended rate between them, as for any reduced rate', () => {
      expect(check(13.5, 23, distributed)).toEqual([]);
    });

    it('names both statutory rates when the regular rate is used', () => {
      const [finding] = check(23, 23, distributed);
      expect(finding.ruleId).toBe(TAX_RATE_CONSISTENCY_RULES.regimeWithRegularRate);
      expect(finding.message).toContain('statutory rate 7.5% / 16%');
    });

    it('does not count as a missing regime', () => {
      expect(check(16, 23, distributed).map(f => f.ruleId)).not.toContain(
        TAX_RATE_CONSISTENCY_RULES.reducedRateWithoutRegime,
      );
    });
  });

  describe('a rate above the regular rate', () => {
    it('is its own data warning, not a missing-regime one', () => {
      const findings = check(24, 23);
      expect(findings.map(f => f.ruleId)).toEqual([TAX_RATE_CONSISTENCY_RULES.rateAboveRegularRate]);
      expect(findings[0].message).toContain('data problem');
      expect(findings[0].message).toContain('24%');
    });

    it('does not claim a regime is missing, nor a regime rate is not entered', () => {
      expect(check(24, 23, {}).map(f => f.ruleId)).toEqual([
        TAX_RATE_CONSISTENCY_RULES.rateAboveRegularRate,
      ]);
    });

    it('covers a pre-2018 year whose regular rate defaulted to 23', () => {
      // 2016: the regular rate was 25%, migrated rows default original_tax_rate to 23
      const findings = checkTaxRateConsistency({
        year: 2016,
        taxRatePercent: 25,
        regularTaxRatePercent: 23,
        incentives: taxIncentivesForYear([], 2016),
      });
      expect(findings.map(f => f.ruleId)).toEqual([TAX_RATE_CONSISTENCY_RULES.rateAboveRegularRate]);
      expect(findings[0].message).toContain('rows from before May 2025 default the regular rate to 23%');
    });
  });
});
