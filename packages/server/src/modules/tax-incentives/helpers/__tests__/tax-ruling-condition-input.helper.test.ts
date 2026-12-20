import { describe, expect, it } from 'vitest';
import {
  normalizeTaxRulingConditionInput,
  taxRulingConditionsForYear,
  type TaxRulingConditionProto,
} from '../tax-ruling-condition-input.helper.js';

const regime = { id: 'regime-1', fromYear: 2020, toYear: 2027 };

describe('normalizeTaxRulingConditionInput', () => {
  const base = { kind: 'RND_SHARE_OF_INCOME', direction: 'AT_LEAST', thresholdPercent: 7 } as const;

  it('defaults excludeAreaA to true and the years to the regime', () => {
    expect(normalizeTaxRulingConditionInput(base, regime)).toEqual({
      ...base,
      fromYear: null,
      toYear: null,
      excludeAreaA: true,
    });
  });

  it('refuses a threshold out of 0 to 100 and years outside the regime', () => {
    expect(() => normalizeTaxRulingConditionInput({ ...base, thresholdPercent: 101 }, regime)).toThrow(
      /thresholdPercent/,
    );
    expect(() => normalizeTaxRulingConditionInput({ ...base, fromYear: 2019 }, regime)).toThrow(
      /within the regime/,
    );
    expect(() =>
      normalizeTaxRulingConditionInput({ ...base, fromYear: 2025, toYear: 2024 }, regime),
    ).toThrow(/before fromYear/);
  });
});

describe('taxRulingConditionsForYear', () => {
  const condition: TaxRulingConditionProto = {
    id: 'condition-1',
    ownerId: 'owner',
    regimeId: 'regime-1',
    kind: 'LOCAL_SUBCONTRACTING_SHARE_OF_RND',
    direction: 'UNDER',
    thresholdPercent: 15,
    fromYear: 2024,
    toYear: null,
    excludeAreaA: true,
  };

  it('takes the conditions of the regimes in force for the year', () => {
    const { conditions, usesDefaults } = taxRulingConditionsForYear([regime], [condition], 2025);
    expect(usesDefaults).toBe(false);
    expect(conditions).toEqual([
      {
        id: 'condition-1',
        regimeId: 'regime-1',
        kind: 'LOCAL_SUBCONTRACTING_SHARE_OF_RND',
        direction: 'UNDER',
        thresholdPercent: 15,
        fromYear: 2024,
        toYear: null,
        excludeAreaA: true,
      },
    ]);
  });

  it('falls back to the defaults before the condition starts and after the regime ends', () => {
    for (const year of [2023, 2028]) {
      const { conditions, usesDefaults } = taxRulingConditionsForYear([regime], [condition], year);
      expect(usesDefaults).toBe(true);
      expect(conditions.map(entry => entry.thresholdPercent)).toEqual([7, 10, 10]);
    }
  });
});
