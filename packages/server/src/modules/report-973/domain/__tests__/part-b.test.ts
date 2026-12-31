import { describe, expect, it } from 'vitest';
import {
  buildPartB,
  checkOverrides,
  FORM_LAYOUT_2021_10,
  PART_B_COLUMNS,
  PART_B_CROSSED_CELLS,
  PART_B_FORM_COLUMNS,
  PART_B_OVER_200,
  PART_B_OVER_75,
  PART_B_ROWS,
  partBCellId,
  type Form973Cell,
  type PartBInput,
  type PartBResult,
  type PartBYearFigures,
} from '../index.js';
import { PFE, partBInput, partBYears, PTE, SPTE } from './fixtures.js';

const build = (overrides: Partial<PartBInput> = {}) => buildPartB(partBInput(overrides));

function cell(result: PartBResult, id: string): Form973Cell {
  const found = result.cells.find(candidate => candidate.id === id);
  if (!found) {
    throw new Error(`No cell ${id}`);
  }
  return found;
}

const valueOf = (result: PartBResult, id: string) => cell(result, id).value;
const ruleIds = (result: PartBResult) => result.issues.map(found => found.ruleId);
const issuesOf = (result: PartBResult, ruleId: string) =>
  result.issues.filter(found => found.ruleId === ruleId);

describe('applicability', () => {
  it.each([
    ['PTE', [PTE]],
    ['SPTE', [SPTE]],
    ['PFE and PTE', [PFE, PTE]],
  ])('builds Part B for %s', (_name, regimes) => {
    const result = build({ regimes });
    expect(result.applicable).toBe(true);
    expect(result.cells.length).toBeGreaterThan(0);
    expect(result.values).not.toBeNull();
    expect(result.eligibility).not.toBeNull();
  });

  it('crosses Part B out for a preferred enterprise and raises nothing, even with bad data', () => {
    const result = build({
      regimes: [PFE],
      years: partBYears({ revenue: [], rdExpenses: [], headcount: [] }),
      rdEmployees: null,
    });
    expect(result).toEqual({
      applicable: false,
      cells: [],
      issues: [],
      values: null,
      eligibility: null,
    });
  });

  it('crosses Part B out when no regime is active', () => {
    expect(build({ regimes: [] }).applicable).toBe(false);
  });
});

describe('the cells of the form', () => {
  it('builds exactly the open cells of the layout, in row order', () => {
    const result = build();
    const expected = PART_B_ROWS.flatMap(row =>
      PART_B_FORM_COLUMNS[row].map(column => partBCellId(row, column)),
    );
    expect(result.cells.map(found => found.id).toSorted()).toEqual([...expected].toSorted());
    expect(result.cells).toHaveLength(27);
    expect(result.cells.map(found => found.id.split('.')[1])).toEqual(
      [...result.cells.map(found => found.id.split('.')[1])].toSorted(
        (a, b) => Number(a!.slice(1)) - Number(b!.slice(1)),
      ),
    );
  });

  it('has a layout definition for every cell it builds, and none for a crossed cell', () => {
    const layoutIds = new Set(
      FORM_LAYOUT_2021_10.cells.filter(found => found.part === 'B').map(found => found.id),
    );
    expect(layoutIds).toEqual(new Set(build().cells.map(found => found.id)));
    for (const id of PART_B_CROSSED_CELLS) {
      expect(layoutIds.has(id)).toBe(false);
    }
  });

  it('crosses out the cells the form crosses out', () => {
    expect(PART_B_CROSSED_CELLS).toEqual([
      // row 11: the tax year
      'B.r11.year',
      // row 12: everything but the average
      'B.r12.yMinus4',
      'B.r12.yMinus3',
      'B.r12.yMinus2',
      'B.r12.yMinus1',
      'B.r12.year',
      // row 13: the average
      'B.r13.avg',
      // row 14: everything but the tax year
      'B.r14.yMinus4',
      'B.r14.yMinus3',
      'B.r14.yMinus2',
      'B.r14.yMinus1',
      'B.r14.avg',
      // row 15: the same
      'B.r15.yMinus4',
      'B.r15.yMinus3',
      'B.r15.yMinus2',
      'B.r15.yMinus1',
      'B.r15.avg',
      // rows 16 and 17: Y-4 and the tax year
      'B.r16.yMinus4',
      'B.r16.year',
      'B.r17.yMinus4',
      'B.r17.year',
    ]);
    expect(PART_B_CROSSED_CELLS.length + 27).toBe(PART_B_ROWS.length * PART_B_COLUMNS.length);
  });

  it('labels every cell with its row and carries the row number as the footnote', () => {
    for (const definition of FORM_LAYOUT_2021_10.cells.filter(found => found.part === 'B')) {
      const row = Number(definition.id.split('.')[1]!.slice(1));
      expect(definition.footnote).toBe(row);
      expect(definition.label).toMatch(/: /);
    }
  });
});

describe('rows 10 to 15', () => {
  const result = build();

  it('row 10: revenue of Y-4 to Y, and the average of Y-3 to Y-1', () => {
    expect(PART_B_FORM_COLUMNS[10].map(column => valueOf(result, partBCellId(10, column)))).toEqual([
      8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000, 12_000_000,
    ]);
  });

  it('row 11: R&D of Y-4 to Y-1, the average of Y-3 to Y-1, and no tax-year cell', () => {
    expect(PART_B_FORM_COLUMNS[11].map(column => valueOf(result, partBCellId(11, column)))).toEqual([
      1_000_000, 1_200_000, 1_500_000, 1_800_000, 1_500_000,
    ]);
    expect(result.cells.some(found => found.id === 'B.r11.year')).toBe(false);
  });

  it('row 12: average R&D over average revenue, in percent', () => {
    expect(valueOf(result, 'B.r12.avg')).toBe(12.5);
  });

  it('row 13: the headcount of Y-4 to Y, and no average', () => {
    expect(PART_B_FORM_COLUMNS[13].map(column => valueOf(result, partBCellId(13, column)))).toEqual([
      40, 50, 60, 70, 80,
    ]);
    expect(result.cells.some(found => found.id === 'B.r13.avg')).toBe(false);
  });

  it('rows 14 and 15: R&D employees of the tax year and their share of the employees', () => {
    expect(valueOf(result, 'B.r14.year')).toBe(20);
    expect(valueOf(result, 'B.r15.year')).toBe(25);
  });

  it('marks the figures as computed, and a derived cell carries its computed value', () => {
    for (const found of result.cells) {
      expect(found.source).toBe('COMPUTED');
      expect(found.computedValue).toBe(found.value);
    }
  });

  it('raises nothing for complete data, only the way the enterprise is eligible', () => {
    expect(ruleIds(result)).toEqual(['973.partB.eligibleBy']);
  });
});

describe('rows 16 and 17: growth against a fixed base', () => {
  it('measures Y-3, Y-2 and Y-1 against Y-4, and averages the three', () => {
    const result = build();
    expect(valueOf(result, 'B.r16.yMinus3')).toBe(25);
    expect(valueOf(result, 'B.r16.yMinus2')).toBe(50);
    expect(valueOf(result, 'B.r16.yMinus1')).toBe(75);
    expect(valueOf(result, 'B.r16.avg')).toBe(50);
    expect(valueOf(result, 'B.r17.yMinus3')).toBe(25);
    expect(valueOf(result, 'B.r17.yMinus2')).toBe(50);
    expect(valueOf(result, 'B.r17.yMinus1')).toBe(75);
    expect(valueOf(result, 'B.r17.avg')).toBe(50);
  });

  it('has no Y-4 or tax-year cell in rows 16 and 17', () => {
    const ids = build().cells.map(found => found.id);
    expect(ids).not.toContain('B.r16.yMinus4');
    expect(ids).not.toContain('B.r16.year');
    expect(ids).not.toContain('B.r17.yMinus4');
    expect(ids).not.toContain('B.r17.year');
  });

  it('uses Y-4 as the base when the first activity year is earlier or equal', () => {
    for (const firstActivityYear of [1999, 2020]) {
      const result = build({ firstActivityYear });
      expect(valueOf(result, 'B.r17.yMinus3')).toBe(25);
    }
  });

  it('uses Y-4 as the base when the first activity year is not known', () => {
    expect(valueOf(build({ firstActivityYear: null }), 'B.r17.yMinus3')).toBe(25);
  });

  it('uses the first activity year as the base when it is later than Y-4', () => {
    // active from 2021 (Y-3): the base is the 2021 figure, so Y-3 itself has 0% growth
    const result = build({
      firstActivityYear: 2021,
      years: partBYears({
        revenue: [null, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
        rdExpenses: [null, 1_200_000, 1_500_000, 1_800_000],
        headcount: [null, 50, 60, 70, 80],
      }),
    });
    expect(valueOf(result, 'B.r17.yMinus3')).toBe(0);
    expect(valueOf(result, 'B.r17.yMinus2')).toBe(20);
    expect(valueOf(result, 'B.r17.yMinus1')).toBe(40);
    expect(valueOf(result, 'B.r17.avg')).toBe(20);
    expect(valueOf(result, 'B.r16.yMinus2')).toBe(20);
    expect(valueOf(result, 'B.r16.yMinus1')).toBe(40);
    expect(valueOf(result, 'B.r16.avg')).toBe(20);
  });

  it('prints the rates even when the headcount or revenue minimum is not met', () => {
    const result = build({
      years: partBYears({
        revenue: [100_000, 150_000, 200_000, 250_000, 300_000],
        rdExpenses: [10_000, 20_000, 30_000, 40_000],
        headcount: [4, 5, 6, 7, 8],
      }),
    });
    expect(valueOf(result, 'B.r17.avg')).toBe(100);
    expect(valueOf(result, 'B.r16.avg')).toBe(50);
    expect(result.eligibility?.tests.REVENUE_GROWTH.status).toBe('FAILS');
    expect(result.eligibility?.tests.HEADCOUNT_GROWTH.status).toBe('FAILS');
  });

  it('leaves growth blank with a warning when the base is 0', () => {
    const result = build({
      years: partBYears({
        revenue: [0, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
        rdExpenses: [0, 1_200_000, 1_500_000, 1_800_000],
        headcount: [40, 50, 60, 70, 80],
      }),
    });
    for (const id of ['B.r17.yMinus3', 'B.r17.yMinus2', 'B.r17.yMinus1', 'B.r17.avg']) {
      expect(valueOf(result, id)).toBeNull();
    }
    expect(valueOf(result, 'B.r16.avg')).toBe(50);
    const warnings = issuesOf(result, '973.partB.zeroBase');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ severity: 'WARNING', part: 'B', path: 'B.r17.avg' });
    expect(warnings[0]!.message).toContain('2020');
  });

  it('leaves growth blank when the base is missing, and reports the year, not a zero base', () => {
    const result = build({
      years: partBYears({
        revenue: [null, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
        rdExpenses: [null, 1_200_000, 1_500_000, 1_800_000],
        headcount: [null, 50, 60, 70, 80],
      }),
    });
    expect(valueOf(result, 'B.r17.avg')).toBeNull();
    expect(valueOf(result, 'B.r16.avg')).toBeNull();
    expect(ruleIds(result)).not.toContain('973.partB.zeroBase');
    expect(issuesOf(result, '973.partB.missingYear')).toHaveLength(1);
  });

  it('computes growth from the unrounded figures, and averages the unrounded rates', () => {
    const result = build({
      years: partBYears({
        revenue: [12_000_000, 15_000_001, 15_000_001, 15_000_001, 16_000_000],
        rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
        headcount: [40.04, 50.04, 50.04, 50.04, 80],
      }),
    });
    // 50.04 / 40.04 - 1 = 24.975...%: printed as 25.0, but not 25
    expect(valueOf(result, 'B.r16.yMinus3')).toBe(25);
    expect(result.values![16].yMinus3).toBeCloseTo(24.975, 3);
    expect(result.values![16].yMinus3).toBeLessThan(25);
    expect(result.eligibility?.tests.HEADCOUNT_GROWTH.status).toBe('FAILS');
  });
});

describe('one decimal for headcounts and percentages, rates from the unrounded figures', () => {
  it('prints headcounts with one decimal', () => {
    const result = build({
      years: partBYears({
        revenue: [8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
        rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
        headcount: [40.04, 50.06, 60.25, 70.34, 80.449],
      }),
      rdEmployees: 20.26,
    });
    expect(valueOf(result, 'B.r13.yMinus4')).toBe(40);
    expect(valueOf(result, 'B.r13.yMinus3')).toBe(50.1);
    expect(valueOf(result, 'B.r13.yMinus2')).toBe(60.3);
    expect(valueOf(result, 'B.r13.yMinus1')).toBe(70.3);
    expect(valueOf(result, 'B.r13.year')).toBe(80.4);
    expect(valueOf(result, 'B.r14.year')).toBe(20.3);
  });

  it('prints percentages with one decimal, rounding half away from zero', () => {
    // 1_020_000 / 12_000_000 = 8.5%; 20.25 / 80 = 25.3125%
    const result = build({
      years: partBYears({
        revenue: [8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
        rdExpenses: [1_000_000, 1_020_000, 1_020_000, 1_020_000],
        headcount: [40, 50, 60, 70, 80],
      }),
      rdEmployees: 20.25,
    });
    expect(valueOf(result, 'B.r12.avg')).toBe(8.5);
    expect(valueOf(result, 'B.r15.year')).toBe(25.3);
  });

  it('computes row 15 from the unrounded counts, and keeps the threshold exact', () => {
    // 16 of 80.04 is 19.99%: printed as 20.0, but below the 20% line
    const result = build({
      years: partBYears({
        revenue: [8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
        rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
        headcount: [40, 50, 60, 70, 80.04],
      }),
      rdEmployees: 16,
    });
    expect(valueOf(result, 'B.r13.year')).toBe(80);
    expect(valueOf(result, 'B.r15.year')).toBe(20);
    expect(result.values![15].year).toBeLessThan(20);
    expect(result.eligibility?.tests.RD_EMPLOYEES.status).toBe('FAILS');
  });

  it('computes row 12 from the unrounded averages, and keeps the 7% line exact', () => {
    // average R&D 835 000 over average revenue 12 000 000 is 6.958%: printed as 7.0, but below 7%
    const result = build({
      years: partBYears({
        revenue: [8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
        rdExpenses: [1_000_000, 835_000, 835_000, 835_000],
        headcount: [40, 50, 60, 70, 80],
      }),
    });
    expect(valueOf(result, 'B.r12.avg')).toBe(7);
    expect(result.values![12].avg).toBeLessThan(7);
    expect(result.eligibility?.tests.RD_RATIO.status).toBe('FAILS');
  });

  it('computes the averages from the unrounded years, not from the printed ones', () => {
    const result = build({
      years: partBYears({
        revenue: [8_000_000, 10_000_000.4, 12_000_000.4, 14_000_000.4, 16_000_000],
        rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
        headcount: [40, 50, 60, 70, 80],
      }),
    });
    expect(valueOf(result, 'B.r10.avg')).toBe(12_000_000);
    expect(valueOf(result, 'B.r10.yMinus3')).toBe(10_000_000);
  });
});

describe('"מעל 75" and "מעל 200"', () => {
  const rich = (rd: readonly number[]) =>
    build({
      years: partBYears({
        revenue: [8e9, 10e9, 12e9, 14e9, 16e9],
        rdExpenses: [1e6, ...rd],
        headcount: [40, 50, 60, 70, 80],
      }),
    });

  it('prints "מעל 75" in row 12 when R&D exceeds NIS 75M in each of Y-3 to Y-1', () => {
    const result = rich([80e6, 90e6, 100e6]);
    expect(valueOf(result, 'B.r12.avg')).toBe(PART_B_OVER_75);
    expect(result.values![12].avg).toBe(PART_B_OVER_75);
    expect(result.eligibility?.tests.RD_RATIO.status).toBe('HOLDS');
  });

  it('shows the rate when one of the years is exactly NIS 75M, or below', () => {
    expect(valueOf(rich([75e6, 90e6, 100e6]), 'B.r12.avg')).toBe(0.7);
    expect(valueOf(rich([80e6, 90e6, 70e6]), 'B.r12.avg')).toBe(0.7);
  });

  it('ignores a high R&D year outside Y-3 to Y-1', () => {
    const result = build({
      years: partBYears({
        revenue: [8e9, 10e9, 12e9, 14e9, 16e9],
        rdExpenses: [200e6, 80e6, 90e6, 70e6],
        headcount: [40, 50, 60, 70, 80],
      }),
    });
    expect(valueOf(result, 'B.r12.avg')).not.toBe(PART_B_OVER_75);
  });

  it('prints "מעל 200" in row 15 from 200 R&D employees', () => {
    const result = build({
      years: partBYears({
        revenue: [8e9, 10e9, 12e9, 14e9, 16e9],
        rdExpenses: [1e9, 1.2e9, 1.5e9, 1.8e9],
        headcount: [400, 500, 600, 700, 800],
      }),
      rdEmployees: 200,
    });
    expect(valueOf(result, 'B.r15.year')).toBe(PART_B_OVER_200);
    expect(result.eligibility?.tests.RD_EMPLOYEES.status).toBe('HOLDS');
  });

  it('shows the rate for 199 R&D employees', () => {
    const result = build({
      years: partBYears({
        revenue: [8e9, 10e9, 12e9, 14e9, 16e9],
        rdExpenses: [1e9, 1.2e9, 1.5e9, 1.8e9],
        headcount: [400, 500, 600, 700, 800],
      }),
      rdEmployees: 199,
    });
    expect(valueOf(result, 'B.r15.year')).toBe(24.9);
  });

  it('prints "מעל 200" even when the headcount is blank', () => {
    const result = build({
      years: partBYears({
        revenue: [8e9, 10e9, 12e9, 14e9, 16e9],
        rdExpenses: [1e9, 1.2e9, 1.5e9, 1.8e9],
        headcount: [400, 500, 600, 700, null],
      }),
      rdEmployees: 250,
    });
    expect(valueOf(result, 'B.r15.year')).toBe(PART_B_OVER_200);
  });
});

describe('years the books do not cover', () => {
  const without2022 = () =>
    build({
      years: partBYears({
        revenue: [8_000_000, 10_000_000, null, 14_000_000, 16_000_000],
        rdExpenses: [1_000_000, 1_200_000, null, 1_800_000],
        headcount: [40, 50, null, 70, 80],
      }),
    });

  it('leaves the year blank, never 0, and the cells derived from it', () => {
    const result = without2022();
    for (const id of ['B.r10.yMinus2', 'B.r11.yMinus2', 'B.r13.yMinus2']) {
      expect(valueOf(result, id)).toBeNull();
      expect(cell(result, id).computedValue).toBeNull();
    }
    for (const id of [
      'B.r10.avg',
      'B.r11.avg',
      'B.r12.avg',
      'B.r16.yMinus2',
      'B.r16.avg',
      'B.r17.yMinus2',
      'B.r17.avg',
    ]) {
      expect(valueOf(result, id), id).toBeNull();
    }
    // the neighbouring years are untouched
    expect(valueOf(result, 'B.r10.yMinus3')).toBe(10_000_000);
    expect(valueOf(result, 'B.r17.yMinus1')).toBe(75);
    expect(result.cells.filter(found => found.value === 0)).toEqual([]);
  });

  it('warns once for the year, naming it and the cells to override', () => {
    const warnings = issuesOf(without2022(), '973.partB.missingYear');
    expect(warnings).toHaveLength(1);
    const [warning] = warnings;
    expect(warning).toMatchObject({ severity: 'WARNING', part: 'B', path: 'B.r10.yMinus2' });
    expect(warning!.message).toContain('2022');
    expect(warning!.message).toContain('revenue (row 10)');
    expect(warning!.message).toContain('R&D expenses (row 11)');
    expect(warning!.message).toContain('employees (row 13)');
    expect(warning!.message).toMatch(/Override .*B\.r10\.yMinus2, B\.r11\.yMinus2, B\.r13\.yMinus2/);
  });

  it('warns for a year with only some figures, naming those', () => {
    const result = build({
      years: partBYears({
        revenue: [8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
        rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
        headcount: [40, 50, 60, null, 80],
      }),
    });
    const [warning] = issuesOf(result, '973.partB.missingYear');
    expect(warning!.message).toContain('2023');
    expect(warning!.message).toContain('employees (row 13)');
    expect(warning!.message).not.toContain('revenue');
    expect(valueOf(result, 'B.r10.avg')).toBe(12_000_000);
    expect(valueOf(result, 'B.r16.avg')).toBeNull();
  });

  it('warns for a year that has no entry at all, and for several years in order', () => {
    const years = partBYears({
      revenue: [8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
      rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
      headcount: [40, 50, 60, 70, 80],
    });
    delete years[2020];
    delete years[2021];
    const result = build({ years });
    const warnings = issuesOf(result, '973.partB.missingYear');
    expect(warnings.map(found => found.path)).toEqual(['B.r10.yMinus4', 'B.r10.yMinus3']);
    expect(warnings[0]!.message).toContain('2020');
    expect(warnings[1]!.message).toContain('2021');
  });

  it('asks for the R&D employees of the tax year when they cannot be told', () => {
    const result = build({ rdEmployees: null });
    const [warning] = issuesOf(result, '973.partB.missingYear');
    expect(warning).toMatchObject({ path: 'B.r14.year' });
    expect(warning!.message).toContain('2024');
    expect(warning!.message).toContain('R&D employees (row 14)');
    expect(valueOf(result, 'B.r14.year')).toBeNull();
    expect(valueOf(result, 'B.r15.year')).toBeNull();
  });

  it('does not ask for the R&D expenses of the tax year, which the form crosses out', () => {
    const years = partBYears({
      revenue: [8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
      rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000, null],
      headcount: [40, 50, 60, 70, 80],
    });
    expect(issuesOf(build({ years }), '973.partB.missingYear')).toEqual([]);
  });

  it('blanks everything for a company with no books at all, without a zero', () => {
    const result = build({
      years: {},
      rdEmployees: null,
    });
    expect(result.cells.every(found => found.value === null)).toBe(true);
    expect(issuesOf(result, '973.partB.missingYear')).toHaveLength(5);
    expect(result.eligibility?.status).toBe('UNDETERMINED');
  });

  it('treats a non-finite figure as missing', () => {
    const years = partBYears({
      revenue: [8_000_000, Number.NaN, 12_000_000, 14_000_000, 16_000_000],
      rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
      headcount: [40, 50, 60, 70, 80],
    });
    const result = build({ years });
    expect(valueOf(result, 'B.r10.yMinus3')).toBeNull();
    expect(issuesOf(result, '973.partB.missingYear')).toHaveLength(1);
  });
});

/*
 * An enterprise established within the three years before the tax year (section 51כד(1) of the Law
 * for the Encouragement of Capital Investments, "מפעל טכנולוגי מועדף"): "ואם המפעל הוקם במהלך שלוש
 * שנות המס האמורות – האמור בפסקה זו התקיים לגבי הוצאות המחקר והפיתוח שלו בתקופה שממועד הקמתו". The R&D
 * test is judged over the period since establishment, so the averages of rows 10 and 11 and row 12
 * run over the active years only, and a year before establishment is not a missing year. The
 * growth alternatives (paragraph 2(ג), (ד)) need the minimum turnover and headcount in the tax year
 * and in each of the three years before it, so an enterprise not active in Y-3 cannot meet them.
 */
describe('an enterprise established within the three years before the tax year', () => {
  /** Established in `first`: no figures before it (the books do not go back that far). */
  const youngFrom = (first: number, overrides: Partial<PartBInput> = {}) => {
    const all = {
      revenue: [8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
      rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
      headcount: [40, 50, 60, 70, 80],
    };
    const keep = <T>(values: readonly T[]) =>
      values.map((value, index) => (2020 + index < first ? null : value));
    return build({
      firstActivityYear: first,
      years: partBYears({
        revenue: keep(all.revenue),
        rdExpenses: keep(all.rdExpenses),
        headcount: keep(all.headcount),
      }),
      ...overrides,
    });
  };

  it('averages over the years from the establishment, with an information issue', () => {
    const result = youngFrom(2022);
    // 2022 and 2023: revenue (12 + 14) / 2, R&D (1.5 + 1.8) / 2
    expect(valueOf(result, 'B.r10.avg')).toBe(13_000_000);
    expect(valueOf(result, 'B.r11.avg')).toBe(1_650_000);
    expect(valueOf(result, 'B.r12.avg')).toBe(12.7);
    const [info] = issuesOf(result, '973.partB.shortAveragePeriod');
    expect(info).toMatchObject({ severity: 'INFO', part: 'B', path: 'B.r12.avg' });
    expect(info!.message).toContain('2022, 2023 only');
    expect(info!.message).toContain('not missing years');
  });

  it('averages over a single year when established in the year before the tax year', () => {
    const result = youngFrom(2023);
    expect(valueOf(result, 'B.r10.avg')).toBe(14_000_000);
    expect(valueOf(result, 'B.r11.avg')).toBe(1_800_000);
    expect(valueOf(result, 'B.r12.avg')).toBe(12.9);
    expect(issuesOf(result, '973.partB.shortAveragePeriod')[0]!.message).toContain('2023 only');
  });

  it('leaves the averages blank when there is no year before the tax year to average', () => {
    const result = youngFrom(2024);
    expect(valueOf(result, 'B.r10.avg')).toBeNull();
    expect(valueOf(result, 'B.r11.avg')).toBeNull();
    expect(valueOf(result, 'B.r12.avg')).toBeNull();
    expect(issuesOf(result, '973.partB.shortAveragePeriod')[0]!.message).toContain('no year');
    expect(result.eligibility?.tests.RD_RATIO.status).toBe('UNKNOWN');
  });

  it('does not report the years before the establishment as missing', () => {
    for (const first of [2021, 2022, 2023, 2024]) {
      expect(issuesOf(youngFrom(first), '973.partB.missingYear'), String(first)).toEqual([]);
    }
  });

  it('still reports a missing year inside the period of activity', () => {
    const result = youngFrom(2022, {
      years: partBYears({
        revenue: [null, null, 12_000_000, null, 16_000_000],
        rdExpenses: [null, null, 1_500_000, 1_800_000],
        headcount: [null, null, 60, 70, 80],
      }),
    });
    const [warning] = issuesOf(result, '973.partB.missingYear');
    expect(warning!.message).toContain('2023');
    expect(warning!.message).toContain('revenue (row 10)');
    expect(valueOf(result, 'B.r10.avg')).toBeNull();
    expect(valueOf(result, 'B.r12.avg')).toBeNull();
  });

  it('raises no information issue when established in Y-3 or earlier', () => {
    for (const first of [2015, 2020, 2021]) {
      expect(issuesOf(youngFrom(first), '973.partB.shortAveragePeriod')).toEqual([]);
    }
    expect(issuesOf(build({ firstActivityYear: null }), '973.partB.shortAveragePeriod')).toEqual([]);
    // established in Y-3: the three years are all active
    expect(valueOf(youngFrom(2021), 'B.r10.avg')).toBe(12_000_000);
  });

  it('judges "מעל 75" over the active years: strictly more than NIS 75M in each of them', () => {
    const rich = (rd2022: number, rd2023: number) =>
      youngFrom(2022, {
        years: partBYears({
          revenue: [null, null, 12e9, 14e9, 16e9],
          rdExpenses: [null, null, rd2022, rd2023],
          headcount: [null, null, 60, 70, 80],
        }),
      });
    expect(valueOf(rich(80e6, 90e6), 'B.r12.avg')).toBe(PART_B_OVER_75);
    expect(valueOf(rich(75e6, 90e6), 'B.r12.avg')).toBe(0.6);
    expect(valueOf(rich(80e6, 75_000_001), 'B.r12.avg')).toBe(PART_B_OVER_75);
  });

  it('says in the information issue that growth is blank before the base, and what an override of a pre-activity cell does', () => {
    const plain = issuesOf(youngFrom(2022), '973.partB.shortAveragePeriod')[0]!;
    expect(plain.message).toContain('rows 16 and 17 are blank for the years before 2022');
    expect(plain.message).not.toContain('overrides of');
    const overridden = youngFrom(2022, { overrides: { 'B.r10.yMinus3': 1_000_000, 'B.r13.yMinus4': 5 } });
    const [info] = issuesOf(overridden, '973.partB.shortAveragePeriod');
    expect(info!.message).toContain('overrides of B.r10.yMinus3, B.r13.yMinus4');
    expect(info!.message).toContain('not used by the averages or the growth rows');
    // printed, but the average ignores it
    expect(valueOf(overridden, 'B.r10.yMinus3')).toBe(1_000_000);
    expect(valueOf(overridden, 'B.r10.avg')).toBe(13_000_000);
    // an override of an active year is not mentioned
    const active = youngFrom(2022, { overrides: { 'B.r10.yMinus2': 1_000_000 } });
    expect(issuesOf(active, '973.partB.shortAveragePeriod')[0]!.message).not.toContain('overrides of');
  });

  it('fails the growth alternatives when not active in Y-3, whatever the other figures are', () => {
    for (const first of [2022, 2023, 2024]) {
      const { tests } = youngFrom(first).eligibility!;
      expect(tests.REVENUE_GROWTH.status, String(first)).toBe('FAILS');
      expect(tests.HEADCOUNT_GROWTH.status, String(first)).toBe('FAILS');
      expect(tests.REVENUE_GROWTH.detail).toContain('not active in 2021');
    }
    // not UNKNOWN even with no figures at all
    const blank = buildPartB(partBInput({ years: {}, firstActivityYear: 2022 }));
    expect(blank.eligibility?.tests.REVENUE_GROWTH.status).toBe('FAILS');
  });

  it('does not fail the growth alternatives for inactivity when active since Y-3', () => {
    const { tests } = youngFrom(2021).eligibility!;
    expect(tests.REVENUE_GROWTH.detail).not.toContain('not active');
    expect(tests.HEADCOUNT_GROWTH.detail).not.toContain('not active');
  });

  it('is judged on the R&D test over the active years, and eligible through another alternative', () => {
    const result = youngFrom(2022);
    expect(result.eligibility?.tests.RD_RATIO.status).toBe('HOLDS');
    expect(result.eligibility?.status).toBe('ELIGIBLE');
    expect(result.eligibility?.eligibleBy).toEqual(['RD_RATIO', 'RD_EMPLOYEES']);
  });

  it('prints the growth rates against the fixed base as before (blank before the base)', () => {
    const result = youngFrom(2022);
    expect(valueOf(result, 'B.r17.yMinus3')).toBeNull();
    expect(valueOf(result, 'B.r17.yMinus2')).toBe(0);
    expect(valueOf(result, 'B.r17.yMinus1')).toBeCloseTo(16.7, 5);
    expect(valueOf(result, 'B.r17.avg')).toBeNull();
    expect(valueOf(result, 'B.r16.avg')).toBeNull();
  });
});

describe('zero denominators', () => {
  it('leaves row 12 blank, with a warning, when the average revenue is 0', () => {
    const result = build({
      years: partBYears({
        revenue: [8_000_000, 0, 0, 0, 16_000_000],
        rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
        headcount: [40, 50, 60, 70, 80],
      }),
    });
    expect(valueOf(result, 'B.r10.avg')).toBe(0);
    expect(valueOf(result, 'B.r12.avg')).toBeNull();
    const [warning] = issuesOf(result, '973.partB.zeroBase');
    expect(warning).toMatchObject({ severity: 'WARNING', path: 'B.r12.avg' });
  });

  it('leaves row 15 blank, with a warning, when there are no employees in the tax year', () => {
    const result = build({
      years: partBYears({
        revenue: [8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
        rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
        headcount: [40, 50, 60, 70, 0],
      }),
      rdEmployees: 0,
    });
    expect(valueOf(result, 'B.r15.year')).toBeNull();
    expect(issuesOf(result, '973.partB.zeroBase')).toMatchObject([{ path: 'B.r15.year' }]);
  });

  it('is quiet when an override already answers the rate', () => {
    const result = build({
      years: partBYears({
        revenue: [8_000_000, 0, 0, 0, 16_000_000],
        rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
        headcount: [40, 50, 60, 70, 80],
      }),
      overrides: { 'B.r12.avg': 9 },
    });
    expect(issuesOf(result, '973.partB.zeroBase')).toEqual([]);
    expect(valueOf(result, 'B.r12.avg')).toBe(9);
  });
});

describe('negative denominators', () => {
  it('leaves row 12 blank, with a warning, when the average revenue is negative', () => {
    const result = build({
      years: partBYears({
        revenue: [8_000_000, -1_000_000, -2_000_000, -3_000_000, 16_000_000],
        rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
        headcount: [40, 50, 60, 70, 80],
      }),
    });
    expect(valueOf(result, 'B.r10.avg')).toBe(-2_000_000);
    expect(valueOf(result, 'B.r12.avg')).toBeNull();
    const [warning] = issuesOf(result, '973.partB.zeroBase');
    expect(warning).toMatchObject({ path: 'B.r12.avg' });
    expect(warning!.message).toContain('negative');
  });

  it('leaves growth blank, with a warning, when the base year is negative', () => {
    const result = build({
      years: partBYears({
        revenue: [-8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
        rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
        headcount: [40, 50, 60, 70, 80],
      }),
    });
    for (const id of ['B.r17.yMinus3', 'B.r17.yMinus2', 'B.r17.yMinus1', 'B.r17.avg']) {
      expect(valueOf(result, id), id).toBeNull();
    }
    const [warning] = issuesOf(result, '973.partB.zeroBase');
    expect(warning).toMatchObject({ severity: 'WARNING', path: 'B.r17.avg' });
    expect(warning!.message).toContain('negative');
    expect(valueOf(result, 'B.r16.avg')).toBe(50);
  });
});

describe('a first year of activity after the tax year', () => {
  it('is an impossible value', () => {
    const result = build({ firstActivityYear: 2025 });
    const [error] = issuesOf(result, '973.partB.impossibleValue');
    expect(error).toMatchObject({ severity: 'ERROR', part: 'B' });
    expect(error!.message).toContain('2025');
    expect(error!.message).toContain('after the tax year (2024)');
  });

  it('is fine in the tax year itself, and when not known', () => {
    expect(issuesOf(build({ firstActivityYear: 2024 }), '973.partB.impossibleValue')).toEqual([]);
    expect(issuesOf(build({ firstActivityYear: null }), '973.partB.impossibleValue')).toEqual([]);
  });
});

describe('impossible figures', () => {
  it('is an error when a headcount is negative', () => {
    const result = build({
      years: partBYears({
        revenue: [8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
        rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
        headcount: [40, -1, 60, 70, 80],
      }),
    });
    const [found] = issuesOf(result, '973.partB.impossibleValue');
    expect(found).toMatchObject({ severity: 'ERROR', path: 'B.r13.yMinus3' });
  });

  it('is an error when there are more R&D employees than employees', () => {
    const result = build({ rdEmployees: 81 });
    const [found] = issuesOf(result, '973.partB.impossibleValue');
    expect(found).toMatchObject({ severity: 'ERROR', path: 'B.r14.year' });
    expect(found!.message).toContain('81');
  });

  it('accepts as many R&D employees as employees', () => {
    expect(issuesOf(build({ rdEmployees: 80 }), '973.partB.impossibleValue')).toEqual([]);
  });

  it('is an error when the R&D employees are negative', () => {
    expect(issuesOf(build({ rdEmployees: -1 }), '973.partB.impossibleValue')).toHaveLength(1);
  });
});

describe('overrides', () => {
  it('replaces a cell and keeps what was computed', () => {
    const result = build({ overrides: { 'B.r10.yMinus3': 11_000_000 } });
    expect(cell(result, 'B.r10.yMinus3')).toEqual({
      id: 'B.r10.yMinus3',
      value: 11_000_000,
      source: 'OVERRIDE',
      computedValue: 10_000_000,
    });
  });

  it('recomputes the cells derived from an overridden figure', () => {
    // average revenue (11 + 12 + 14) / 3 = 12.333M, average R&D 1.5M, 12.162% of it
    const result = build({ overrides: { 'B.r10.yMinus3': 11_000_000 } });
    expect(valueOf(result, 'B.r10.avg')).toBe(12_333_333);
    expect(valueOf(result, 'B.r12.avg')).toBe(12.2);
    expect(valueOf(result, 'B.r17.yMinus3')).toBe(37.5);
    expect(cell(result, 'B.r17.yMinus3').source).toBe('COMPUTED');
    expect(valueOf(result, 'B.r17.avg')).toBeCloseTo(((37.5 + 50 + 75) / 3), 1);
  });

  it('fills a missing year from an override, and the derived cells follow', () => {
    const years = partBYears({
      revenue: [8_000_000, 10_000_000, null, 14_000_000, 16_000_000],
      rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
      headcount: [40, 50, 60, 70, 80],
    });
    const result = build({ years, overrides: { 'B.r10.yMinus2': 12_000_000 } });
    expect(valueOf(result, 'B.r10.avg')).toBe(12_000_000);
    expect(valueOf(result, 'B.r12.avg')).toBe(12.5);
    expect(valueOf(result, 'B.r17.avg')).toBe(50);
    expect(cell(result, 'B.r10.yMinus2')).toMatchObject({ source: 'OVERRIDE', computedValue: null });
    expect(issuesOf(result, '973.partB.missingYear')).toEqual([]);
  });

  it('computes the rate from an overridden average', () => {
    const result = build({ overrides: { 'B.r11.avg': 3_000_000 } });
    expect(valueOf(result, 'B.r11.avg')).toBe(3_000_000);
    expect(cell(result, 'B.r11.avg').computedValue).toBe(1_500_000);
    expect(valueOf(result, 'B.r12.avg')).toBe(25);
    expect(cell(result, 'B.r12.avg').computedValue).toBe(25);
  });

  it('bases growth on an overridden base year', () => {
    const result = build({ overrides: { 'B.r13.yMinus4': 50 } });
    expect(valueOf(result, 'B.r16.yMinus3')).toBe(0);
    expect(valueOf(result, 'B.r16.yMinus2')).toBe(20);
    expect(valueOf(result, 'B.r16.yMinus1')).toBe(40);
  });

  it('recomputes the R&D employee rate from an overridden count', () => {
    const result = build({ overrides: { 'B.r14.year': 8 } });
    expect(valueOf(result, 'B.r15.year')).toBe(10);
    expect(result.eligibility?.tests.RD_EMPLOYEES.status).toBe('FAILS');
  });

  it('replaces a rate with a number or with the text it can print', () => {
    expect(valueOf(build({ overrides: { 'B.r12.avg': PART_B_OVER_75 } }), 'B.r12.avg')).toBe(
      PART_B_OVER_75,
    );
    const rate = build({ overrides: { 'B.r15.year': PART_B_OVER_200 } });
    expect(cell(rate, 'B.r15.year')).toMatchObject({
      value: PART_B_OVER_200,
      source: 'OVERRIDE',
      computedValue: 25,
    });
    expect(rate.eligibility?.tests.RD_EMPLOYEES.status).toBe('HOLDS');
  });

  it('feeds eligibility the final figures: an overridden rate decides the R&D test', () => {
    const result = buildPartB({
      ...partBInput(),
      overrides: { 'B.r12.avg': 5 },
    });
    expect(result.eligibility?.tests.RD_RATIO.status).toBe('FAILS');
    expect(result.eligibility?.status).toBe('NOT_ELIGIBLE');
  });

  it('ignores a text override a cell cannot print, as a stray override', () => {
    const result = build({ overrides: { 'B.r10.yMinus3': PART_B_OVER_75 } });
    expect(cell(result, 'B.r10.yMinus3').source).toBe('COMPUTED');
    expect(buildPartB(partBInput({ overrides: { 'B.r12.avg': PART_B_OVER_200 } })).cells).toContainEqual(
      expect.objectContaining({ id: 'B.r12.avg', source: 'COMPUTED', value: 12.5 }),
    );
  });

  it('is accepted by checkOverrides for the open cells, and refused for a crossed one', () => {
    const { valid, issues } = checkOverrides(FORM_LAYOUT_2021_10.cells, {
      'B.r10.yMinus3': 11_000_000,
      'B.r12.avg': PART_B_OVER_75,
      'B.r15.year': PART_B_OVER_200,
      'B.r11.year': 5,
      'B.r12.avg ': 5,
    });
    expect(Object.keys(valid).toSorted()).toEqual(['B.r10.yMinus3', 'B.r12.avg', 'B.r15.year']);
    expect(issues.map(found => found.ruleId)).toEqual([
      '973.override.unknownCell',
      '973.override.unknownCell',
    ]);
  });

  it('refuses text on a Part B cell that lists none, and the wrong text on one that does', () => {
    const { valid, issues } = checkOverrides(FORM_LAYOUT_2021_10.cells, {
      'B.r10.yMinus3': 'abc',
      'B.r12.avg': PART_B_OVER_200,
      'B.r15.year': 'abc',
    });
    expect(valid).toEqual({});
    expect(issues.map(found => found.ruleId)).toEqual([
      '973.override.invalidValue',
      '973.override.invalidValue',
      '973.override.invalidValue',
    ]);
  });
});

describe('the figures behind the cells', () => {
  it('returns the unrounded figures after overrides, row by row', () => {
    const result = build({ overrides: { 'B.r13.yMinus4': 50 } });
    expect(result.values![10]).toMatchObject({ yMinus4: 8_000_000, avg: 12_000_000, year: 16_000_000 });
    expect(result.values![11]).toMatchObject({ yMinus1: 1_800_000, avg: 1_500_000 });
    expect(result.values![11]).not.toHaveProperty('year');
    expect(result.values![12]).toEqual({ avg: 12.5 });
    expect(result.values![13]).toMatchObject({ yMinus4: 50, year: 80 });
    expect(result.values![14]).toEqual({ year: 20 });
    expect(result.values![15]).toEqual({ year: 25 });
    expect(result.values![16]).toMatchObject({ yMinus3: 0, yMinus1: 40 });
  });
});

describe('the source of the R&D employees (row 14)', () => {
  it('says nothing when the loader states no source', () => {
    const result = build();
    expect(ruleIds(result)).not.toContain('973.partB.rdEmployeesDerived');
    expect(ruleIds(result)).not.toContain('973.partB.rdEmployeesUnstated');
    expect(ruleIds(result)).not.toContain('973.partB.rdSalaryMismatch');
  });

  it('informs when every employee is counted as R&D because the salary is booked to R&D', () => {
    const result = build({
      rdEmployees: 80,
      rdEmployeesBasis: 'ALL_SALARY_IN_RD',
      salaryInRd: true,
    });
    expect(issuesOf(result, '973.partB.rdEmployeesDerived')).toMatchObject([
      { severity: 'INFO', path: 'B.r14.year' },
    ]);
    expect(valueOf(result, 'B.r14.year')).toBe(80);
    expect(ruleIds(result)).not.toContain('973.partB.rdSalaryMismatch');
  });

  it('does not inform when an override replaced the derived figure', () => {
    const result = build({
      rdEmployees: 80,
      rdEmployeesBasis: 'ALL_SALARY_IN_RD',
      salaryInRd: true,
      overrides: { 'B.r14.year': 30 },
    });
    expect(ruleIds(result)).not.toContain('973.partB.rdEmployeesDerived');
  });

  it('warns once, with its own rule, when the R&D employees are unstated', () => {
    const result = build({ rdEmployees: null, rdEmployeesBasis: 'UNSTATED', salaryInRd: false });
    expect(valueOf(result, 'B.r14.year')).toBeNull();
    expect(issuesOf(result, '973.partB.rdEmployeesUnstated')).toMatchObject([
      { severity: 'WARNING', path: 'B.r14.year' },
    ]);
    // the generic missing-year warning does not repeat it
    expect(issuesOf(result, '973.partB.missingYear')).toEqual([]);
  });

  it('is quiet about unstated R&D employees when an override fills the cell', () => {
    const result = build({
      rdEmployees: null,
      rdEmployeesBasis: 'UNSTATED',
      salaryInRd: false,
      overrides: { 'B.r14.year': 10 },
    });
    expect(ruleIds(result)).not.toContain('973.partB.rdEmployeesUnstated');
  });
});

describe('R&D employees against the salary expense', () => {
  it('warns when there are R&D employees but the salary is not booked to R&D', () => {
    const result = build({ rdEmployees: 20, salaryInRd: false });
    expect(issuesOf(result, '973.partB.rdSalaryMismatch')).toMatchObject([
      { severity: 'WARNING', path: 'B.r14.year' },
    ]);
  });

  it('accepts no R&D employees when the salary is not booked to R&D', () => {
    expect(ruleIds(build({ rdEmployees: 0, salaryInRd: false }))).not.toContain(
      '973.partB.rdSalaryMismatch',
    );
  });

  it('warns when the whole salary is booked to R&D but fewer employees are R&D employees', () => {
    const result = build({ rdEmployees: 20, salaryInRd: true });
    expect(issuesOf(result, '973.partB.rdSalaryMismatch')).toHaveLength(1);
  });

  it('accepts all employees as R&D when the whole salary is booked to R&D', () => {
    expect(ruleIds(build({ rdEmployees: 80, salaryInRd: true }))).not.toContain(
      '973.partB.rdSalaryMismatch',
    );
  });

  it('does not check when the books could not say, or the headcount is blank', () => {
    expect(ruleIds(build({ salaryInRd: null }))).not.toContain('973.partB.rdSalaryMismatch');
    expect(ruleIds(build({ rdEmployees: null, salaryInRd: false }))).not.toContain(
      '973.partB.rdSalaryMismatch',
    );
  });

  it('judges the final figure: an override that fixes the count clears the warning', () => {
    const result = build({
      rdEmployees: 20,
      salaryInRd: true,
      overrides: { 'B.r14.year': 80 },
    });
    expect(ruleIds(result)).not.toContain('973.partB.rdSalaryMismatch');
  });
});

describe('the R&D flag stated for only some workers', () => {
  const unflagged = { workers: 2, names: ['Worker A', 'Worker B'] };

  it('warns, naming the workers, who count as not R&D', () => {
    const result = build({ rdEmployeesBasis: 'FLAGGED', rdEmployeesUnflagged: unflagged });
    const found = issuesOf(result, '973.partB.rdEmployeesPartlyStated');
    expect(found).toMatchObject([{ severity: 'WARNING', path: 'B.r14.year' }]);
    expect(found[0]!.message).toContain('2 workers');
    expect(found[0]!.message).toContain('Worker A, Worker B');
    expect(found[0]!.message).toContain('not R&D');
  });

  it('is silent when every flag is stated, or the source is not the flags', () => {
    expect(
      ruleIds(
        build({
          rdEmployeesBasis: 'FLAGGED',
          rdEmployeesUnflagged: { workers: 0, names: [] },
        }),
      ),
    ).not.toContain('973.partB.rdEmployeesPartlyStated');
    expect(
      ruleIds(build({ rdEmployeesBasis: 'ALL_SALARY_IN_RD', rdEmployeesUnflagged: unflagged })),
    ).not.toContain('973.partB.rdEmployeesPartlyStated');
  });

  it('is silent when an override fills row 14', () => {
    const result = build({
      rdEmployeesBasis: 'FLAGGED',
      rdEmployeesUnflagged: unflagged,
      overrides: { 'B.r14.year': 10 },
    });
    expect(ruleIds(result)).not.toContain('973.partB.rdEmployeesPartlyStated');
  });
});

describe('what the salary statement rests on', () => {
  it('says that reclassification charges outside the salary charges are not seen', () => {
    const result = build({
      rdEmployees: 80,
      rdEmployeesBasis: 'ALL_SALARY_IN_RD',
      salaryInRd: true,
      salaryBasis: 'LEDGER',
    });
    expect(issuesOf(result, '973.partB.rdEmployeesDerived')[0]!.message).toContain(
      'reclassification charges outside them',
    );
  });

  it('says the setting was used when the salary charges have no ledger', () => {
    const result = build({
      rdEmployees: 20,
      salaryInRd: false,
      salaryBasis: 'SETTING',
    });
    expect(issuesOf(result, '973.partB.rdSalaryMismatch')[0]!.message).toContain(
      'salary expense category of the settings',
    );
  });

  it('does not judge a split salary expense, and says it is split when unstated', () => {
    const result = build({
      rdEmployees: null,
      rdEmployeesBasis: 'UNSTATED',
      salaryInRd: null,
      salaryBasis: 'MIXED',
    });
    expect(ruleIds(result)).not.toContain('973.partB.rdSalaryMismatch');
    expect(issuesOf(result, '973.partB.rdEmployeesUnstated')[0]!.message).toContain('split');
  });
});

describe('years that may cover only part of the year', () => {
  const withPartial = (year: number, partial: NonNullable<PartBYearFigures['partial']>) => {
    const years = partBInput().years;
    return { ...years, [year]: { ...years[year]!, partial } };
  };

  it('informs once per such year, without scaling anything', () => {
    const years = withPartial(2023, { salaryMonths: 7 });
    const result = build({ years });
    const found = issuesOf(result, '973.partB.partialYear');
    expect(found).toMatchObject([{ severity: 'INFO', path: 'B.r10.yMinus1' }]);
    expect(found[0]!.message).toContain('7 of 12 months');
    expect(valueOf(result, 'B.r13.yMinus1')).toBe(70);
  });

  it('names the incorporation date and flags the base of the growth rates', () => {
    const years = withPartial(2020, { incorporatedOn: '2020-06-15' });
    const result = build({ years, firstActivityYear: 2020 });
    const found = issuesOf(result, '973.partB.partialYear');
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain('incorporated on 2020-06-15');
    expect(found[0]!.message).toContain('rows 16 and 17');
    expect(found[0]!.path).toBe('B.r16.avg');
  });

  it('is silent for a year before the enterprise was active, and when nothing is partial', () => {
    expect(ruleIds(build())).not.toContain('973.partB.partialYear');
    const years = withPartial(2020, { salaryMonths: 3 });
    expect(ruleIds(build({ years, firstActivityYear: 2021 }))).not.toContain(
      '973.partB.partialYear',
    );
  });
});
