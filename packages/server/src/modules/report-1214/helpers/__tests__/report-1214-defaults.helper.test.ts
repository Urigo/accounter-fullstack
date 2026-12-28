import { describe, expect, it } from 'vitest';
import { getLayout, supportedTaxYears } from '@accounter/opcn1214-generator';
import {
  AMOUNT_DEFAULTS,
  amountDefaultsFor,
  applyForm6111ObligationDefault,
  checkAmountOverridesAgainstDefaults,
  defaultAmountIssues,
  FORM_6111_TURNOVER_THRESHOLDS,
  form6111ObligationFromTurnover,
  form6111TurnoverThresholdFor,
  form6111TurnoverThresholdIssues,
  REPORT_1214_DEFAULT_RULES,
} from '../report-1214-defaults.helper.js';

const YEAR = 2024;

describe('AMOUNT_DEFAULTS', () => {
  it('defaults 072 and 081 to 0, and 263 / 122 / 162 to "not applicable"', () => {
    expect(amountDefaultsFor(YEAR)).toEqual({
      '072': 0,
      '081': 0,
      '122': 2,
      '162': 9,
      '263': 9,
    });
  });

  it('only defaults input codes whose layout accepts the value', () => {
    for (const year of supportedTaxYears()) {
      const codes = getLayout(year).records['1000'].codes;
      for (const [code, entry] of Object.entries(AMOUNT_DEFAULTS)) {
        const def = codes.find(candidate => candidate.code === code);
        expect(def, `${year}: ${code}`).toBeDefined();
        expect(def!.derived).toBe(false);
        if (def!.kind === 'enum') {
          expect(def!.values!.map(value => value.value)).toContain(entry!.amount);
        } else {
          expect(entry!.amount === 0 ? def!.zeroAllowed : true).toBe(true);
        }
      }
    }
  });

  it('is frozen', () => {
    expect(Object.isFrozen(AMOUNT_DEFAULTS)).toBe(true);
  });
});

describe('checkAmountOverridesAgainstDefaults', () => {
  it('notes a non-zero 081, and not 072, which the books compute', () => {
    const issues = checkAmountOverridesAgainstDefaults({ '072': 500, '081': 1000 }, YEAR);
    expect(issues).toEqual([
      {
        ruleId: REPORT_1214_DEFAULT_RULES.overrideDiffersFromDefault,
        severity: 'info',
        path: 'amounts["081"]',
        code: '081',
        message: expect.stringMatching(/^Code 081 is set by hand to 1000; its default is 0, as nothing in the books maps to it/),
      },
    ]);
  });

  it('says nothing about overrides of 263, 122 and 162, or of codes without a default', () => {
    expect(
      checkAmountOverridesAgainstDefaults(
        { '263': 1, '122': 1, '162': 1, '018': 4, '094': 5 },
        YEAR,
      ),
    ).toEqual([]);
  });
});

describe('FORM_6111_TURNOVER_THRESHOLDS', () => {
  it('has a threshold for every supported tax year, equal to the one the layout prints at 834', () => {
    for (const year of supportedTaxYears()) {
      const threshold = FORM_6111_TURNOVER_THRESHOLDS[year];
      expect(threshold, `${year}`).toBeDefined();
      const printed = JSON.stringify(getLayout(year)).match(
        /המחזור מכלל העסקים הוא מעל ([\d,]+)/,
      );
      expect(printed, `${year}: the 834 text`).not.toBeNull();
      expect(Number(printed![1].replaceAll(',', ''))).toBe(threshold);
    }
  });
});

describe('form6111TurnoverThresholdFor', () => {
  it('is the one printed on the form while the business stores none', () => {
    expect(form6111TurnoverThresholdFor(2024)).toEqual({
      amount: 256_410,
      fromYear: 2024,
      source: 'form',
    });
  });

  it('is the one the profile of the year stores, over the form of that year', () => {
    expect(form6111TurnoverThresholdFor(2025, [{ year: 2025, amount: 300_000 }])).toEqual({
      amount: 300_000,
      fromYear: 2025,
      source: 'profile',
    });
  });

  it('is the latest earlier year\'s when the year has none, stored or printed', () => {
    // no form is known for 2027: the latest printed one is carried
    expect(form6111TurnoverThresholdFor(2027)).toEqual({
      amount: 256_410,
      fromYear: 2025,
      source: 'form',
    });
    const stored = [
      { year: 2026, amount: 270_000 },
      { year: 2029, amount: 290_000 },
      { year: 2024, amount: 250_000 },
    ];
    expect(form6111TurnoverThresholdFor(2028, stored)).toEqual({
      amount: 270_000,
      fromYear: 2026,
      source: 'profile',
    });
    // a later form wins over an earlier profile: it is the nearer year
    expect(form6111TurnoverThresholdFor(2025, [{ year: 2024, amount: 250_000 }])).toEqual({
      amount: 256_410,
      fromYear: 2025,
      source: 'form',
    });
  });

  it('is unknown before the first year that has one', () => {
    expect(form6111TurnoverThresholdFor(2023)).toBeUndefined();
    expect(form6111TurnoverThresholdFor(2023, [{ year: 2024, amount: 1 }])).toBeUndefined();
  });
});

describe('form6111TurnoverThresholdIssues', () => {
  it('says so when the year uses an earlier year\'s threshold, and only then', () => {
    expect(form6111TurnoverThresholdIssues(2025, form6111TurnoverThresholdFor(2025))).toEqual([]);
    expect(form6111TurnoverThresholdIssues(2023, undefined)).toEqual([]);
    expect(
      form6111TurnoverThresholdIssues(
        2027,
        form6111TurnoverThresholdFor(2027, [{ year: 2026, amount: 270_000 }]),
      ),
    ).toEqual([
      {
        ruleId: REPORT_1214_DEFAULT_RULES.form6111TurnoverThresholdFromEarlierYear,
        severity: 'info',
        path: 'declarations.form6111TurnoverThreshold',
        message:
          'No turnover threshold for form 6111 is set for 2027, so the threshold of 2026 is used: 270000. Check it against the 2027 form (next to 834) and set it in the 1214 profile',
      },
    ]);
  });
});

describe('form6111ObligationFromTurnover', () => {
  it('is obliged only above the threshold', () => {
    expect(form6111ObligationFromTurnover(256_411, 256_410)).toBe('obliged');
    expect(form6111ObligationFromTurnover(256_410, 256_410)).toBe('notObliged');
    expect(form6111ObligationFromTurnover(0, 256_410)).toBe('notObliged');
  });

  it('has no answer without a turnover or a threshold', () => {
    expect(form6111ObligationFromTurnover(undefined, 256_410)).toBeUndefined();
    expect(form6111ObligationFromTurnover(Number.NaN, 256_410)).toBeUndefined();
    expect(form6111ObligationFromTurnover(1_000_000, undefined)).toBeUndefined();
  });
});

describe('applyForm6111ObligationDefault', () => {
  it('compares with the threshold it is given, when the year has its own', () => {
    const declarations: Parameters<typeof applyForm6111ObligationDefault>[0] = {};
    const [issue] = applyForm6111ObligationDefault(declarations, 280_000, YEAR, 300_000);
    expect(declarations.form6111Obligation).toBe('notObliged');
    expect(issue.message).toContain(`is not above the ${YEAR} threshold of 300000`);
  });

  it('sets an unset 834 from the turnover, with an info issue', () => {
    const declarations = {};
    const issues = applyForm6111ObligationDefault(declarations, 1_000_000, YEAR);
    expect(declarations).toEqual({ form6111Obligation: 'obliged' });
    expect(issues).toEqual([
      expect.objectContaining({
        ruleId: REPORT_1214_DEFAULT_RULES.form6111ObligationFromTurnover,
        severity: 'info',
        path: 'declarations.form6111Obligation',
      }),
    ]);
  });

  it('keeps a stored answer that differs from the turnover, with a warning', () => {
    const declarations = { form6111Obligation: 'notObliged' as const };
    const issues = applyForm6111ObligationDefault(declarations, 1_000_000, YEAR);
    expect(declarations).toEqual({ form6111Obligation: 'notObliged' });
    expect(issues).toEqual([
      expect.objectContaining({
        ruleId: REPORT_1214_DEFAULT_RULES.form6111ObligationConflict,
        severity: 'warning',
      }),
    ]);
  });

  it('says which way the turnover points, in each case', () => {
    const message = (stored: 'obliged' | 'notObliged' | undefined, turnover: number) =>
      applyForm6111ObligationDefault({ form6111Obligation: stored }, turnover, YEAR)[0]?.message;
    expect(message(undefined, 1_000_000)).toMatch(
      /of 1000000 is above the 2024 threshold of 256410, so the company must file form 6111/,
    );
    expect(message(undefined, 100_000)).toMatch(
      /of 100000 is not above the 2024 threshold of 256410, so the company need not file form 6111/,
    );
    expect(message('obliged', 100_000)).toMatch(
      /^The 1214 profile says the company must file form 6111 \(834\), but the turnover \(code 094\) of 100000 is not above/,
    );
    expect(message('notObliged', 1_000_000)).toMatch(
      /^The 1214 profile says the company need not file form 6111 \(834\), but the turnover \(code 094\) of 1000000 is above/,
    );
  });

  it('says nothing when the stored answer agrees, or is "not relevant"', () => {
    expect(
      applyForm6111ObligationDefault({ form6111Obligation: 'obliged' }, 1_000_000, YEAR),
    ).toEqual([]);
    expect(
      applyForm6111ObligationDefault({ form6111Obligation: 'notRelevant' }, 1_000_000, YEAR),
    ).toEqual([]);
  });

  it('leaves 834 unset without a turnover', () => {
    const declarations = {};
    expect(applyForm6111ObligationDefault(declarations, undefined, YEAR)).toEqual([]);
    // a year before any threshold
    expect(applyForm6111ObligationDefault(declarations, 1_000_000, 2023)).toEqual([]);
    expect(declarations).toEqual({});
  });
});

describe('defaultAmountIssues', () => {
  const row = (code: string, amount: number, source: 'COMPUTED' | 'OVERRIDE' | 'DEFAULT') => ({
    code,
    amount,
    source,
  });

  it('says nothing when no amount took its default', () => {
    expect(defaultAmountIssues([row('094', 5, 'COMPUTED'), row('263', 1, 'OVERRIDE')])).toEqual([]);
  });

  it('names one default by its code, and several in one note, in row order', () => {
    expect(defaultAmountIssues([row('263', 9, 'DEFAULT')])).toEqual([
      expect.objectContaining({
        ruleId: REPORT_1214_DEFAULT_RULES.defaultUsed,
        severity: 'info',
        path: 'amounts["263"]',
        code: '263',
      }),
    ]);
    const [note] = defaultAmountIssues([
      row('122', 2, 'DEFAULT'),
      row('162', 9, 'DEFAULT'),
      row('263', 1, 'OVERRIDE'),
    ]);
    expect(note).toMatchObject({ path: 'amounts', severity: 'info' });
    expect(note).not.toHaveProperty('code');
    expect(note!.message).toMatch(/^Codes 122 = 2, 162 = 9 are not set and take their defaults/);
  });
});
