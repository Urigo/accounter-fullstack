import { describe, expect, it } from 'vitest';
import {
  buildPartE,
  partEBaselineYears,
  partECellId,
  PART_E_ROWS,
  type PartERow,
  type PartERowInput,
} from '../index.js';
import { partEInput } from './fixtures.js';

function build(rows: Parameters<typeof partEInput>[0] = {}, overrides = {}) {
  const result = buildPartE({ ...partEInput(rows), overrides });
  const cell = (row: PartERow, column: Parameters<typeof partECellId>[1]) =>
    result.cells.find(found => found.id === partECellId(row, column))!;
  return { ...result, cell, ruleIds: result.issues.map(found => found.ruleId) };
}

describe('partEBaselineYears', () => {
  it('is the two years before the first benefit year', () => {
    expect(partEBaselineYears(2019)).toEqual([2017, 2018]);
  });
});

describe('Part E calculation', () => {
  it('computes the two-year average, the change amount and the change rate of every row', () => {
    const { values, issues } = build();
    expect(values[31]).toEqual({ baseline: 11, year: 20, changeAmount: 9, changeRate: 81.82 });
    expect(values[32]).toEqual({ baseline: 16, year: 30, changeAmount: 14, changeRate: 87.5 });
    expect(values[33]).toEqual({
      baseline: 1_100_000,
      year: 2_000_000,
      changeAmount: 900_000,
      changeRate: 81.82,
    });
    expect(values[34]).toEqual({
      baseline: 1_600_000,
      year: 3_000_000,
      changeAmount: 1_400_000,
      changeRate: 87.5,
    });
    expect(issues).toEqual([]);
  });

  it('emits four cells per row with the stable IDs, all computed', () => {
    const { cells, cell } = build();
    expect(cells).toHaveLength(16);
    expect(cell(31, 'baseline')).toEqual({
      id: 'E.r31.baseline',
      value: 11,
      source: 'COMPUTED',
      computedValue: 11,
    });
    expect(cell(34, 'changeRate').id).toBe('E.r34.changeRate');
  });

  it('marks tax-year values a person typed as INPUT', () => {
    const { cell } = build({
      32: {
        baselineYear1: 15,
        baselineYear2: 17,
        taxYear: { value: 30, source: 'INPUT' },
      },
    });
    expect(cell(32, 'year')).toMatchObject({ value: 30, source: 'INPUT', computedValue: null });
    expect(cell(32, 'baseline').source).toBe('COMPUTED');
  });

  it('shows a negative change as a negative amount and rate', () => {
    const { values } = build({ 31: { baselineYear1: 10, baselineYear2: 20, taxYear: 12 } });
    expect(values[31]).toMatchObject({ baseline: 15, changeAmount: -3, changeRate: -20 });
  });

  it('shows no change as 0 and 0%', () => {
    const { values } = build({ 31: { baselineYear1: 10, baselineYear2: 10, taxYear: 10 } });
    expect(values[31]).toMatchObject({ changeAmount: 0, changeRate: 0 });
  });

  it('keeps weighted headcount at 2 decimals and rounds salaries to whole shekels', () => {
    const { values } = build({
      31: { baselineYear1: 10.333, baselineYear2: 10.5, taxYear: 12.126 },
      33: { baselineYear1: 1_000_001, baselineYear2: 1_000_000, taxYear: 2_000_000 },
    });
    // average 10.4165 -> 10.42; year 12.126 -> 12.13; change = 12.13 - 10.42 = 1.71
    expect(values[31]).toMatchObject({ baseline: 10.42, year: 12.13, changeAmount: 1.71 });
    // average 1,000,000.5 -> 1,000,001 (half away from zero)
    expect(values[33]).toMatchObject({ baseline: 1_000_001, changeAmount: 999_999 });
  });
});

describe('Part E given baseline (the profile stores one two-year average per row)', () => {
  const given = (row: PartERowInput) => build({ 31: row });

  it('takes precedence over the two years, as an INPUT cell', () => {
    const { cell, values, ruleIds } = given({
      baseline: 14,
      baselineYear1: 10,
      baselineYear2: 12,
      taxYear: 20,
    });
    expect(cell(31, 'baseline')).toEqual({
      id: 'E.r31.baseline',
      value: 14,
      source: 'INPUT',
      computedValue: null,
    });
    expect(values[31]).toEqual({ baseline: 14, year: 20, changeAmount: 6, changeRate: 42.86 });
    expect(ruleIds).toEqual([]);
  });

  it('needs no per-year values and raises no "missing" issue', () => {
    const { values, ruleIds } = given({
      baseline: 14,
      baselineYear1: null,
      baselineYear2: null,
      taxYear: 20,
    });
    expect(values[31].baseline).toBe(14);
    expect(ruleIds).toEqual([]);
  });

  it('is INPUT whatever the source of the measure says, and rounds like a computed one', () => {
    const { cell } = given({
      baseline: { value: 14.126, source: 'COMPUTED' },
      baselineYear1: null,
      baselineYear2: null,
      taxYear: 20,
    });
    expect(cell(31, 'baseline')).toMatchObject({ value: 14.13, source: 'INPUT' });
  });

  it('is ignored when null or absent: the years decide', () => {
    for (const baseline of [null, undefined]) {
      const { cell, values } = given({
        baseline,
        baselineYear1: 10,
        baselineYear2: 12,
        taxYear: 20,
      });
      expect(values[31].baseline).toBe(11);
      expect(cell(31, 'baseline').source).toBe('COMPUTED');
    }
    expect(
      given({ baseline: null, baselineYear1: 10, baselineYear2: null, taxYear: 20 }).ruleIds,
    ).toEqual(['973.partE.valueMissing']);
  });

  it('keeps a zero baseline (a given 0 is an answer) and warns about the rate', () => {
    const { values, ruleIds } = given({
      baseline: 0,
      baselineYear1: null,
      baselineYear2: null,
      taxYear: 20,
    });
    expect(values[31]).toMatchObject({ baseline: 0, changeAmount: 20, changeRate: null });
    expect(ruleIds).toEqual(['973.partE.zeroBaseline']);
  });

  it('warns about a negative baseline', () => {
    expect(
      given({ baseline: -1, baselineYear1: null, baselineYear2: null, taxYear: 20 }).ruleIds,
    ).toContain('973.partE.negativeValue');
  });

  it('can still be overridden, keeping no computed value', () => {
    const { cell } = build(
      { 31: { baseline: 14, baselineYear1: null, baselineYear2: null, taxYear: 20 } },
      { 'E.r31.baseline': 8 },
    );
    expect(cell(31, 'baseline')).toMatchObject({
      value: 8,
      source: 'OVERRIDE',
      computedValue: null,
    });
  });
});

describe('Part E baseline source', () => {
  const input = (source: 'COMPUTED' | 'INPUT', other: 'COMPUTED' | 'INPUT') =>
    build({
      31: {
        baselineYear1: { value: 10, source },
        baselineYear2: { value: 12, source: other },
        taxYear: 20,
      },
    });

  it('is INPUT when both baseline years are INPUT, with no computed value behind it', () => {
    expect(input('INPUT', 'INPUT').cell(31, 'baseline')).toEqual({
      id: 'E.r31.baseline',
      value: 11,
      source: 'INPUT',
      computedValue: null,
    });
  });

  it('is COMPUTED when either year comes from the books', () => {
    expect(input('INPUT', 'COMPUTED').cell(31, 'baseline').source).toBe('COMPUTED');
    expect(input('COMPUTED', 'INPUT').cell(31, 'baseline').source).toBe('COMPUTED');
    expect(input('COMPUTED', 'COMPUTED').cell(31, 'baseline').source).toBe('COMPUTED');
  });

  it('is an OVERRIDE with no computed value behind it when a person replaces it', () => {
    const { cell } = build(
        {
          31: {
            baselineYear1: { value: 10, source: 'INPUT' },
            baselineYear2: { value: 12, source: 'INPUT' },
            taxYear: 20,
          },
        },
        { 'E.r31.baseline': 8 },
      );
    expect(cell(31, 'baseline')).toMatchObject({
      value: 8,
      source: 'OVERRIDE',
      computedValue: null,
    });
  });
});

describe('Part E zero baseline', () => {
  it('leaves the rate blank with a warning, not 0 and not infinite', () => {
    const { values, cell, issues } = build({
      31: { baselineYear1: 0, baselineYear2: 0, taxYear: 5 },
    });
    expect(values[31]).toEqual({ baseline: 0, year: 5, changeAmount: 5, changeRate: null });
    expect(cell(31, 'changeRate')).toMatchObject({ value: null, computedValue: null });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      ruleId: '973.partE.zeroBaseline',
      severity: 'WARNING',
      path: 'E.r31.changeRate',
    });
  });

  it('is a zero baseline only when the average is 0, not when one year is', () => {
    expect(build({ 31: { baselineYear1: 0, baselineYear2: 4, taxYear: 5 } }).values[31]).toMatchObject(
      { baseline: 2, changeRate: 150 },
    );
  });

  it('does not warn when the rate is overridden', () => {
    const { values, ruleIds } = build(
      { 31: { baselineYear1: 0, baselineYear2: 0, taxYear: 5 } },
      { 'E.r31.changeRate': 100 },
    );
    expect(values[31].changeRate).toBe(100);
    expect(ruleIds).toEqual([]);
  });
});

describe('Part E missing and invalid inputs', () => {
  it('leaves the baseline and the cells derived from it blank when a baseline year is missing', () => {
    const { values, ruleIds, issues } = build({
      32: { baselineYear1: null, baselineYear2: 17, taxYear: 30 },
    });
    expect(values[32]).toEqual({ baseline: null, year: 30, changeAmount: null, changeRate: null });
    expect(ruleIds).toEqual(['973.partE.valueMissing']);
    expect(issues[0]?.message).toContain('first');
  });

  it('names both missing baseline years', () => {
    const { issues } = build({ 32: { baselineYear1: null, baselineYear2: null, taxYear: 30 } });
    expect(issues[0]?.message).toContain('first and second');
  });

  it('leaves the change blank when the tax year is missing', () => {
    const { values, issues } = build({
      31: { baselineYear1: 10, baselineYear2: 12, taxYear: null },
    });
    expect(values[31]).toEqual({ baseline: 11, year: null, changeAmount: null, changeRate: null });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ ruleId: '973.partE.valueMissing', path: 'E.r31.year' });
  });

  it('treats NaN and infinity as missing', () => {
    const { values } = build({
      31: { baselineYear1: Number.NaN, baselineYear2: 12, taxYear: Number.POSITIVE_INFINITY },
    });
    expect(values[31]).toMatchObject({ baseline: null, year: null });
  });

  it('flags a negative input as an error but still computes', () => {
    const { values, issues } = build({ 31: { baselineYear1: 10, baselineYear2: 12, taxYear: -2 } });
    expect(values[31].year).toBe(-2);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ ruleId: '973.partE.negativeValue', severity: 'ERROR' });
  });
});

describe('Part E group against Israel', () => {
  it('warns when a group figure is below the Israel figure, per column', () => {
    const { issues } = build({
      32: { baselineYear1: 5, baselineYear2: 5, taxYear: 25 },
      34: { baselineYear1: 1_500_000, baselineYear2: 1_700_000, taxYear: 1_000_000 },
    });
    expect(issues.map(found => [found.ruleId, found.path])).toEqual([
      ['973.partE.groupBelowIsrael', 'E.r32.baseline'],
      ['973.partE.groupBelowIsrael', 'E.r34.year'],
    ]);
  });

  it('accepts a group equal to Israel', () => {
    const { ruleIds } = build({ 32: { baselineYear1: 10, baselineYear2: 12, taxYear: 20 } });
    expect(ruleIds).toEqual([]);
  });
});

describe('Part E overrides', () => {
  it('feeds an overridden baseline into the change cells', () => {
    const { values, cell } = build({}, { 'E.r31.baseline': 10 });
    expect(values[31]).toMatchObject({ baseline: 10, changeAmount: 10, changeRate: 100 });
    expect(cell(31, 'baseline')).toMatchObject({
      value: 10,
      source: 'OVERRIDE',
      computedValue: 11,
    });
    expect(cell(31, 'changeAmount')).toMatchObject({ value: 10, source: 'COMPUTED' });
  });

  it('feeds an overridden tax-year value into the change cells', () => {
    const { values, cell } = build({}, { 'E.r31.year': 22 });
    expect(values[31]).toMatchObject({ year: 22, changeAmount: 11, changeRate: 100 });
    expect(cell(31, 'year')).toMatchObject({ source: 'OVERRIDE', computedValue: 20 });
  });

  it('replaces a change cell on its own, keeping the computed value', () => {
    const { values, cell } = build({}, { 'E.r31.changeAmount': 99 });
    expect(values[31]).toMatchObject({ changeAmount: 99, changeRate: 81.82 });
    expect(cell(31, 'changeAmount')).toMatchObject({
      value: 99,
      source: 'OVERRIDE',
      computedValue: 9,
    });
  });

  it('fills a baseline that has no inputs, without a missing-value warning', () => {
    const { values, ruleIds } = build(
      { 31: { baselineYear1: null, baselineYear2: null, taxYear: 20 } },
      { 'E.r31.baseline': 8 },
    );
    expect(values[31]).toMatchObject({ baseline: 8, changeAmount: 12, changeRate: 150 });
    expect(ruleIds).toEqual([]);
  });

  it('ignores a text override of a numeric cell', () => {
    const { values } = build({}, { 'E.r31.baseline': 'מעל 75' });
    expect(values[31].baseline).toBe(11);
  });
});

describe('Part E partial-year coverage', () => {
  const yearOf = (slot: 'baselineYear1' | 'baselineYear2' | 'taxYear') =>
    ({ baselineYear1: 2018, baselineYear2: 2019, taxYear: 2021 })[slot];
  const coverage = (months: Partial<Record<'baselineYear1' | 'baselineYear2' | 'taxYear', number | null>>) =>
    Object.fromEntries(
      Object.entries(months).map(([slot, monthsCovered]) => [
        slot,
        { year: yearOf(slot as 'taxYear'), monthsCovered },
      ]),
    );
  function buildWith(
    months: Parameters<typeof coverage>[0],
    rows: Parameters<typeof partEInput>[0] = {},
    overrides = {},
  ) {
    const result = buildPartE({ ...partEInput(rows), coverage: coverage(months), overrides });
    return result.issues.filter(found => found.ruleId === '973.partE.partialYear');
  }

  it('warns once for a partially covered baseline year, naming the year and the months', () => {
    const found = buildWith({ baselineYear1: 6 });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      severity: 'WARNING',
      part: 'E',
      path: 'E.r31.baseline',
    });
    expect(found[0]!.message).toContain('Salary records cover 6 of 12 months of 2018');
    expect(found[0]!.message).toContain('understated');
    expect(found[0]!.message).toContain(
      "check that each month's payroll run is finalized, or that its salary records were imported, or enter the two-year average in the profile's Part E baseline (or override the cell)",
    );
    // Every row with a computed value of the slot is named, in one issue.
    expect(found[0]!.message).toContain('מספר עובדים בישראל');
    expect(found[0]!.message).toContain('שכר עובדים בקבוצה');
  });

  it('warns once per partially covered slot', () => {
    const found = buildWith({ baselineYear1: 1, baselineYear2: 11, taxYear: 6 });
    expect(found.map(issue => issue.path)).toEqual(['E.r31.baseline', 'E.r31.baseline', 'E.r31.year']);
    expect(found[1]!.message).toContain('11 of 12 months of 2019');
  });

  it('warns for a partially covered tax year, pointing at the year cell', () => {
    const found = buildWith({ taxYear: 6 });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ path: 'E.r31.year' });
    expect(found[0]!.message).toContain('Salary records cover 6 of 12 months of 2021');
    expect(found[0]!.message).toContain(
      "check that each month's payroll run is finalized, or that its salary records were imported, or override the cell if the months without records are genuine",
    );
    expect(found[0]!.message).not.toContain('profile');
  });

  it('points at the first row that uses a books figure, skipping rows with typed values', () => {
    const typed = { value: 20, source: 'INPUT' } as const;
    const found = buildWith(
      { taxYear: 6 },
      { 31: { baselineYear1: 10, baselineYear2: 12, taxYear: typed } },
    );
    expect(found).toHaveLength(1);
    expect(found[0]!.path).toBe('E.r32.year');
    expect(found[0]!.message).not.toContain('מספר עובדים בישראל');
  });

  it('is silent when the profile baseline supersedes the baseline years', () => {
    const rows = {
      31: { baseline: 11, baselineYear1: 10, baselineYear2: 12, taxYear: 20 },
      32: { baseline: 16, baselineYear1: 15, baselineYear2: 17, taxYear: 30 },
      33: { baseline: 1_100_000, baselineYear1: 1_000_000, baselineYear2: 1_200_000, taxYear: 2_000_000 },
      34: { baseline: 1_600_000, baselineYear1: 1_500_000, baselineYear2: 1_700_000, taxYear: 3_000_000 },
    };
    expect(buildWith({ baselineYear1: 6, baselineYear2: 6 }, rows)).toEqual([]);
    // The tax year is not part of the baseline: it still warns.
    expect(buildWith({ baselineYear1: 6, taxYear: 6 }, rows).map(issue => issue.path)).toEqual([
      'E.r31.year',
    ]);
  });

  it('is silent when a cell override replaces the affected cell', () => {
    const baselineOverrides = Object.fromEntries(
      PART_E_ROWS.map(row => [partECellId(row, 'baseline'), 5]),
    );
    const yearOverrides = Object.fromEntries(
      PART_E_ROWS.map(row => [partECellId(row, 'year'), 5]),
    );
    expect(buildWith({ baselineYear1: 6, baselineYear2: 6 }, {}, baselineOverrides)).toEqual([]);
    expect(buildWith({ taxYear: 6 }, {}, yearOverrides)).toEqual([]);
    // An override of one row leaves the others: the issue then names the first remaining row.
    const oneRow = buildWith({ taxYear: 6 }, {}, { 'E.r31.year': 5 });
    expect(oneRow.map(issue => issue.path)).toEqual(['E.r32.year']);
  });

  it.each([0, 12, null, undefined])('is silent for coverage %s', months => {
    expect(
      buildWith({ baselineYear1: months as number, baselineYear2: months as number, taxYear: months as number }),
    ).toEqual([]);
  });

  it('is silent when coverage is absent', () => {
    expect(buildPartE(partEInput()).issues).toEqual([]);
    expect(buildPartE({ ...partEInput(), coverage: { taxYear: null } }).issues).toEqual([]);
  });

  it('is silent when the measure is an INPUT object', () => {
    const typed = (value: number) => ({ value, source: 'INPUT' }) as const;
    const rows = Object.fromEntries(
      PART_E_ROWS.map(row => [
        row,
        { baselineYear1: typed(10), baselineYear2: typed(12), taxYear: typed(20) },
      ]),
    );
    expect(buildWith({ baselineYear1: 6, baselineYear2: 6, taxYear: 6 }, rows)).toEqual([]);
  });

  it('is silent when the measure is missing, and when the other baseline year is missing', () => {
    expect(
      buildWith({ taxYear: 6 }, { 31: { baselineYear1: 10, baselineYear2: 12, taxYear: null } }).map(
        issue => issue.path,
      ),
    ).toEqual(['E.r32.year']);
    // With one baseline year missing the average is blank: no figure of the year is used.
    const rows = Object.fromEntries(
      PART_E_ROWS.map(row => [row, { baselineYear1: 10, baselineYear2: null, taxYear: 20 }]),
    );
    expect(buildWith({ baselineYear1: 6 }, rows)).toEqual([]);
  });

  it('ignores a coverage that is not a whole number of months from 1 to 11', () => {
    expect(buildWith({ taxYear: 5.5 })).toEqual([]);
    expect(buildWith({ taxYear: -3 })).toEqual([]);
    expect(buildWith({ taxYear: 13 })).toEqual([]);
  });
});

describe('Part E worker kinds', () => {
  const typed = { value: 20, source: 'INPUT' } as const;
  const build = (
    coverage: Parameters<typeof buildPartE>[0]['coverage'],
    rows: Parameters<typeof partEInput>[0] = {},
    overrides = {},
  ) => buildPartE({ ...partEInput(rows), coverage, overrides }).issues;
  const only = (issues: ReturnType<typeof build>, ruleId: string) =>
    issues.filter(found => found.ruleId === ruleId);

  it('warns about excluded rows, naming the count, the workers, the rows and the year', () => {
    const found = only(
      build({ taxYear: { year: 2021, monthsCovered: 12, excluded: { rows: 12, workers: 1 } } }),
      '973.partE.workersExcluded',
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ severity: 'WARNING', part: 'E', path: 'E.r31.year' });
    expect(found[0]!.message).toContain(
      '12 salary rows of 1 worker whose kind is not Israeli employee were left out of',
    );
    expect(found[0]!.message).toContain('2021');
    expect(found[0]!.message).toContain('מספר עובדים בישראל');
  });

  it('warns once per slot, and for a baseline year points at the baseline cell', () => {
    const found = only(
      build({
        baselineYear1: { year: 2018, monthsCovered: 12, excluded: { rows: 1, workers: 1 } },
        baselineYear2: { year: 2019, monthsCovered: 12, excluded: { rows: 3, workers: 2 } },
        taxYear: { year: 2021, monthsCovered: 12, excluded: { rows: 5, workers: 2 } },
      }),
      '973.partE.workersExcluded',
    );
    expect(found.map(issue => issue.path)).toEqual(['E.r31.baseline', 'E.r31.baseline', 'E.r31.year']);
    expect(found[0]!.message).toContain('1 salary row of 1 worker whose kind is not Israeli employee was left out');
    expect(found[1]!.message).toContain('3 salary rows of 2 workers');
  });

  it('also reports workers with no worker record that were counted as Israeli employees', () => {
    const found = only(
      build({
        taxYear: {
          year: 2021,
          monthsCovered: 12,
          excluded: { rows: 0, workers: 0, unclassifiedWorkers: 2 },
        },
      }),
      '973.partE.workersExcluded',
    );
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain('2 workers have no worker record');
    expect(found[0]!.message).not.toContain('left out');
  });

  it('is silent when the slot has no books figure in use', () => {
    const coverage = {
      taxYear: { year: 2021, monthsCovered: 12, excluded: { rows: 12, workers: 1 }, controllingShareholders: 1 },
    };
    // a typed tax year in the Israel rows, group rows are typed too
    const rows = {
      31: { baselineYear1: 10, baselineYear2: 12, taxYear: typed },
      32: { baselineYear1: 15, baselineYear2: 17, taxYear: typed },
      33: { baselineYear1: 1_000_000, baselineYear2: 1_200_000, taxYear: typed },
      34: { baselineYear1: 1_500_000, baselineYear2: 1_700_000, taxYear: typed },
    };
    const issues = build(coverage, rows);
    expect(only(issues, '973.partE.workersExcluded')).toEqual([]);
    expect(only(issues, '973.partE.controllingShareholdersIncluded')).toEqual([]);
    // an override of the cell supersedes the books figure as well
    const overridden = build(coverage, {}, { 'E.r31.year': 5, 'E.r32.year': 6, 'E.r33.year': 7, 'E.r34.year': 8 });
    expect(only(overridden, '973.partE.workersExcluded')).toEqual([]);
  });

  it('is silent when the profile baseline supersedes the baseline years', () => {
    const rows = {
      31: { baseline: 11, baselineYear1: 10, baselineYear2: 12, taxYear: 20 },
      32: { baseline: 16, baselineYear1: 15, baselineYear2: 17, taxYear: 30 },
      33: { baseline: 1_100_000, baselineYear1: 1_000_000, baselineYear2: 1_200_000, taxYear: 2_000_000 },
      34: { baseline: 1_600_000, baselineYear1: 1_500_000, baselineYear2: 1_700_000, taxYear: 3_000_000 },
    };
    const issues = build(
      {
        baselineYear1: { year: 2018, monthsCovered: 12, excluded: { rows: 2, workers: 1 }, controllingShareholders: 1 },
      },
      rows,
    );
    expect(only(issues, '973.partE.workersExcluded')).toEqual([]);
    expect(only(issues, '973.partE.controllingShareholdersIncluded')).toEqual([]);
  });

  it('raises the information about controlling shareholders, with the count and the year', () => {
    const found = only(
      build({ taxYear: { year: 2021, monthsCovered: 12, controllingShareholders: 2 } }),
      '973.partE.controllingShareholdersIncluded',
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ severity: 'INFO', part: 'E', path: 'E.r31.year' });
    expect(found[0]!.message).toContain('2 controlling shareholders are included');
    expect(found[0]!.message).toContain('2021');
    expect(found[0]!.message).toContain("pending the accountant's decision");
  });

  it('raises neither rule when nothing was excluded and there are no controlling shareholders', () => {
    const issues = build({ taxYear: { year: 2021, monthsCovered: 12, excluded: { rows: 0, workers: 0 } } });
    expect(only(issues, '973.partE.workersExcluded')).toEqual([]);
    expect(only(issues, '973.partE.controllingShareholdersIncluded')).toEqual([]);
  });

  it('keeps the partial-year warning independent of the worker rules', () => {
    const issues = build({
      taxYear: { year: 2021, monthsCovered: 6, excluded: { rows: 6, workers: 1 } },
    });
    expect(only(issues, '973.partE.partialYear')).toHaveLength(1);
    expect(only(issues, '973.partE.workersExcluded')).toHaveLength(1);
  });
});
