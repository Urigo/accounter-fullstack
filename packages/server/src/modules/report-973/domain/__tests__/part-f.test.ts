import { describe, expect, it } from 'vitest';
import {
  allowedPartFColumns,
  buildPartF,
  isPartFCellAllowed,
  PART_F_ALLOWED_COLUMNS,
  PART_F_COLUMNS,
  PART_F_RECONCILIATION_TOLERANCE,
  PART_F_ROWS,
  partFColumnForRate,
  partFRowsFor,
  reconcilePartFTotal,
  splitByAreaShare,
  validatePartF,
  type Form973RegimeFamily,
  type PartFAmounts,
  type PartFInput,
} from '../index.js';
import { partFInput, PFE, PTE, SPFE, SPTE } from './fixtures.js';

type Area = 'AREA_A' | 'OTHER' | 'DISTRIBUTED' | null;

function build(overrides: Partial<PartFInput> = {}) {
  const result = buildPartF(partFInput(overrides));
  return { ...result, ruleIds: result.issues.map(found => found.ruleId) };
}

function validate(amounts: PartFAmounts, regimes: Form973RegimeFamily[], area: Area = 'OTHER') {
  return validatePartF(amounts, { regimes, area: { area } }).map(found => found.ruleId);
}

describe('the allowed-cells matrix (knowledge.md §3, Part F)', () => {
  it('is exactly the form: 35 -> 6/7.5/12, 36 -> 5/7.5/8/16/corp (6% and 12% crossed out), 37 and 38 -> corp', () => {
    expect(PART_F_ALLOWED_COLUMNS).toEqual({
      35: ['c6', 'c7_5', 'c12'],
      36: ['c5', 'c7_5', 'c8', 'c16', 'corp'],
      37: ['corp'],
      38: ['corp'],
    });
  });

  it('answers per cell', () => {
    const allowed = PART_F_ROWS.flatMap(row =>
      PART_F_COLUMNS.filter(column => isPartFCellAllowed(row, column)).map(
        column => `${row}.${column}`,
      ),
    );
    expect(allowed).toHaveLength(3 + 5 + 1 + 1);
    expect(isPartFCellAllowed(35, 'corp')).toBe(false);
    expect(isPartFCellAllowed(36, 'c6')).toBe(false);
    expect(isPartFCellAllowed(36, 'c12')).toBe(false);
    expect(isPartFCellAllowed(37, 'c5')).toBe(false);
    expect(isPartFCellAllowed(38, 'corp')).toBe(true);
  });

  it('files rows 36 and 38 for a preferred enterprise and every row for a technological one', () => {
    expect(partFRowsFor([PFE])).toEqual([36, 38]);
    expect(partFRowsFor([SPFE])).toEqual([36, 38]);
    expect(partFRowsFor([PFE, PTE])).toEqual([35, 36, 37, 38]);
    expect(partFRowsFor([SPTE])).toEqual([35, 36, 37, 38]);
  });
});

describe('allowedPartFColumns per regime and area', () => {
  it.each([
    ['PFE outside Area A', [PFE], 'OTHER', 36, ['c16', 'corp']],
    ['PFE in Area A', [PFE], 'AREA_A', 36, ['c7_5', 'corp']],
    ['PFE, area not stated (nothing can be excluded)', [PFE], null, 36, ['c7_5', 'c16', 'corp']],
    ['distributed PFE', [PFE], 'DISTRIBUTED', 36, ['c7_5', 'c16', 'corp']],
    ['SPFE outside Area A', [SPFE], 'OTHER', 36, ['c8', 'corp']],
    ['SPFE in Area A', [SPFE], 'AREA_A', 36, ['c5', 'corp']],
    ['distributed SPFE', [SPFE], 'DISTRIBUTED', 36, ['c5', 'c8', 'corp']],
    ['PTE alone has only מס חברות in row 36', [PTE], 'OTHER', 36, ['corp']],
    ['SPTE alone has only מס חברות in row 36', [SPTE], 'OTHER', 36, ['corp']],
    ['PTE outside Area A, row 35', [PTE], 'OTHER', 35, ['c12']],
    ['PTE in Area A, row 35', [PTE], 'AREA_A', 35, ['c7_5']],
    ['distributed PTE, row 35', [PTE], 'DISTRIBUTED', 35, ['c7_5', 'c12']],
    ['SPTE, row 35 (6% in every area)', [SPTE], 'AREA_A', 35, ['c6']],
    ['SPTE, row 35 outside Area A', [SPTE], 'OTHER', 35, ['c6']],
    ['PTE, row 37', [PTE], 'OTHER', 37, ['corp']],
    ['any regime, row 38', [PFE], 'OTHER', 38, ['corp']],
    ['PFE has no row 35', [PFE], 'OTHER', 35, []],
    ['SPFE has no row 37', [SPFE], 'OTHER', 37, []],
    ['PFE with PTE, row 36 outside Area A', [PFE, PTE], 'OTHER', 36, ['c16', 'corp']],
    ['PFE with PTE, row 35 outside Area A', [PFE, PTE], 'OTHER', 35, ['c12']],
  ] as const)('%s', (_name, regimes, area, row, expected) => {
    expect(allowedPartFColumns(row, [...regimes], { area })).toEqual(expected);
  });
});

describe('validatePartF', () => {
  it('accepts the default shape of a preferred enterprise', () => {
    expect(validate({ 36: { c16: 900_000 }, 38: { corp: 100_000 } }, [PFE])).toEqual([]);
  });

  it('treats 0 and empty cells as empty', () => {
    expect(validate({ 37: { c5: 0 }, 36: {} }, [PFE])).toEqual([]);
  });

  it('reports a cell the form does not allow, for every disallowed position', () => {
    for (const row of PART_F_ROWS) {
      for (const column of PART_F_COLUMNS) {
        if (isPartFCellAllowed(row, column)) {
          continue;
        }
        expect(validate({ [row]: { [column]: 1 } }, [PTE, PFE, SPFE, SPTE], 'DISTRIBUTED')).toEqual(
          ['973.partF.disallowedCell'],
        );
      }
    }
  });

  it('reports rows 35 and 37 for a preferred enterprise', () => {
    expect(validate({ 35: { c12: 1 } }, [PFE])).toEqual(['973.partF.rowNotApplicable']);
    expect(validate({ 37: { corp: 1 } }, [SPFE])).toEqual(['973.partF.rowNotApplicable']);
    expect(validate({ 35: { c12: 1 }, 37: { corp: 1 } }, [PTE])).toEqual([]);
  });

  it('allows the 6% cell of row 35 only with an SPTE', () => {
    expect(validate({ 35: { c6: 1 } }, [PTE])).toEqual(['973.partF.specialRateWithoutSpte']);
    expect(validate({ 35: { c6: 1 } }, [SPTE])).toEqual([]);
    expect(validate({ 35: { c6: 1 } }, [PTE, SPTE])).toEqual([]);
  });

  it('follows the place of activity for 7.5% against 12% (and 5% against 8%, 16%)', () => {
    expect(validate({ 35: { c7_5: 1 } }, [PTE], 'OTHER')).toEqual(['973.partF.areaMismatch']);
    expect(validate({ 35: { c12: 1 } }, [PTE], 'AREA_A')).toEqual(['973.partF.areaMismatch']);
    expect(validate({ 36: { c16: 1 } }, [PFE], 'AREA_A')).toEqual(['973.partF.areaMismatch']);
    expect(validate({ 36: { c5: 1 } }, [SPFE], 'OTHER')).toEqual(['973.partF.areaMismatch']);
    expect(validate({ 36: { c8: 1 } }, [SPFE], 'AREA_A')).toEqual(['973.partF.areaMismatch']);
  });

  it('has no 6% or 12% in row 36: the form crosses them out, even for a technological enterprise', () => {
    expect(validate({ 36: { c12: 1 } }, [PTE], 'OTHER')).toEqual(['973.partF.disallowedCell']);
    expect(validate({ 36: { c6: 1 } }, [SPTE], 'OTHER')).toEqual(['973.partF.disallowedCell']);
    expect(validate({ 36: { corp: 1 } }, [PTE], 'OTHER')).toEqual([]);
  });

  it('warns, instead of failing, when the place of activity is not stated', () => {
    const issues = validatePartF(
      { 35: { c7_5: 1, c6: 1 }, 36: { c16: 1, corp: 1 } },
      { regimes: [PTE, SPTE, PFE], area: { area: null } },
    );
    expect(issues.map(found => [found.ruleId, found.severity, found.path])).toEqual([
      ['973.partF.areaUnknown', 'WARNING', 'F.r35.c7_5'],
      ['973.partF.areaUnknown', 'WARNING', 'F.r36.c16'],
    ]);
  });

  it('still checks the regime when the area is not stated', () => {
    expect(
      validatePartF({ 36: { c5: 1 } }, { regimes: [PFE], area: { area: null } }).map(
        found => found.ruleId,
      ),
    ).toEqual(['973.partF.areaUnknown', '973.partF.rateRegimeMismatch']);
  });

  it('allows both sets of rates only for a distributed enterprise', () => {
    expect(validate({ 35: { c7_5: 1, c12: 1 } }, [PTE], 'DISTRIBUTED')).toEqual([]);
    expect(validate({ 36: { c7_5: 1, c16: 1 } }, [PFE], 'DISTRIBUTED')).toEqual([]);
    expect(validate({ 35: { c7_5: 1, c12: 1 } }, [PTE], 'AREA_A')).toEqual([
      '973.partF.areaMismatch',
    ]);
  });

  it('warns when a rate belongs to none of the active regimes', () => {
    expect(validate({ 36: { c5: 1 } }, [PFE], 'AREA_A')).toEqual(['973.partF.rateRegimeMismatch']);
    expect(validate({ 36: { c16: 1 } }, [PTE], 'OTHER')).toEqual(['973.partF.rateRegimeMismatch']);
    expect(validate({ 36: { c7_5: 1 } }, [PTE], 'AREA_A')).toEqual([
      '973.partF.rateRegimeMismatch',
    ]);
    expect(validate({ 35: { c12: 1 } }, [SPTE], 'OTHER')).toEqual(['973.partF.rateRegimeMismatch']);
    expect(validate({ 35: { c7_5: 1 } }, [SPTE], 'AREA_A')).toEqual([
      '973.partF.rateRegimeMismatch',
    ]);
    expect(validate({ 35: { c12: 1 } }, [PTE], 'OTHER')).toEqual([]);
    expect(validate({ 36: { c7_5: 1 } }, [SPFE], 'AREA_A')).toEqual([
      '973.partF.rateRegimeMismatch',
    ]);
  });

  it('skips the regime checks when no regime is active', () => {
    expect(validate({ 35: { c12: 1 }, 36: { c5: 1 } }, [], 'AREA_A')).toEqual([
      '973.partF.areaMismatch',
    ]);
  });

  it('puts the path of the cell and the severity on each issue', () => {
    const [found] = validatePartF(
      { 37: { c5: 5 } },
      { regimes: [PTE], area: { area: 'OTHER' } },
    );
    expect(found).toMatchObject({
      ruleId: '973.partF.disallowedCell',
      severity: 'ERROR',
      path: 'F.r37.c5',
      part: 'F',
    });
  });
});

describe('partFColumnForRate', () => {
  it.each([
    [5, 'c5'],
    [6, 'c6'],
    [7.5, 'c7_5'],
    [8, 'c8'],
    [12, 'c12'],
    [16, 'c16'],
  ] as const)('maps %s%% to %s', (rate, column) => {
    expect(partFColumnForRate(rate)).toBe(column);
  });

  it('has no column for a rate the form does not print, or none', () => {
    expect(partFColumnForRate(9)).toBeNull();
    expect(partFColumnForRate(23)).toBeNull();
    expect(partFColumnForRate(null)).toBeNull();
  });
});

describe('splitByAreaShare', () => {
  it.each([
    // amount, Area A share (percent), Area A part, other part
    [1_000_000, 40, 400_000, 600_000],
    [100, 25, 25, 75],
    [101, 35, 35, 66], // other is the larger part and takes the remainder
    [101, 65, 66, 35], // Area A is the larger part and takes the remainder
    [10, 15, 2, 8], // 1.5 rounds up for the smaller part
    [1, 30, 0, 1], // the larger part takes the whole shekel
    [1, 70, 1, 0],
    [1, 50, 1, 0], // equal shares: the extra shekel goes to Area A
    [1_000_001, 50, 500_001, 500_000],
    [100.4, 50, 50, 50], // rounded to whole shekels first
    [100.5, 50, 51, 50],
    [0, 40, 0, 0],
    [-101, 35, -35, -66], // a loss keeps its sign
    [-1, 50, -1, 0],
    [1_000, 0, 0, 1_000], // a share of 0 puts everything in the other area
    [1_000, 100, 1_000, 0], // and 100 everything in Area A
    [1_000, 0.5, 5, 995], // the unit is percent: 0.5 is half a percent
    [1_000, 12.5, 125, 875],
  ])('splits %s at %s% into %s and %s', (amount, share, areaA, other) => {
    expect(splitByAreaShare(amount, share)).toEqual({ areaA, other });
  });

  it('always adds up to the rounded amount and gives the remainder to the larger part', () => {
    for (const amount of [0, 1, 2, 3, 7, 99, 100, 101, 12_345, 999_999]) {
      for (let percent = 0; percent <= 100; percent++) {
        const { areaA, other } = splitByAreaShare(amount, percent);
        expect(areaA + other).toBe(amount);
        expect(Number.isInteger(areaA) && Number.isInteger(other)).toBe(true);
        expect(areaA).toBeGreaterThanOrEqual(0);
        expect(other).toBeGreaterThanOrEqual(0);
        if (percent > 50) {
          expect(areaA).toBeGreaterThanOrEqual(other);
        } else if (percent < 50) {
          expect(other).toBeGreaterThanOrEqual(areaA);
        }
      }
    }
  });

  it.each([-1, 100.01, 101, 1000, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects the share %s, which is not a percent from 0 to 100',
    share => {
      expect(() => splitByAreaShare(100, share)).toThrow(RangeError);
    },
  );

  it('never yields negative zero', () => {
    expect(Object.is(splitByAreaShare(-1, 30).areaA, 0)).toBe(true);
    expect(Object.is(splitByAreaShare(-100, 0).areaA, 0)).toBe(true);
    expect(Object.is(splitByAreaShare(-100, 100).other, 0)).toBe(true);
  });
});

describe('the default split of a preferred enterprise', () => {
  it('puts the taxable income in the regime rate column and the 991 income in מס חברות', () => {
    const { amounts, totals, grandTotal, issues } = build();
    expect(amounts).toEqual({ 36: { c16: 1_000_000 }, 38: { corp: 100_000 } });
    expect(totals).toEqual({ c16: 1_000_000, corp: 100_000 });
    expect(grandTotal).toBe(1_100_000);
    expect(issues.map(found => [found.ruleId, found.severity])).toEqual([
      ['973.partF.defaultAssumesAllPreferred', 'INFO'],
    ]);
  });

  it('says it assumes all the income is preferred income, only when it places row 36', () => {
    expect(build().ruleIds).toEqual(['973.partF.defaultAssumesAllPreferred']);
    expect(build({ taxableIncomeAmount: 0 }).ruleIds).toEqual([]);
    expect(build({ statutoryRates: { areaA: 7.5, other: null } }).ruleIds).not.toContain(
      '973.partF.defaultAssumesAllPreferred',
    );
  });

  it('uses the Area A rate column in Area A', () => {
    expect(build({ area: { area: 'AREA_A' } }).amounts[36]).toEqual({ c7_5: 1_000_000 });
  });

  it('treats an unstated area as outside Area A for the default, and warns about the column', () => {
    const { amounts, ruleIds } = build({ area: { area: null } });
    expect(amounts[36]).toEqual({ c16: 1_000_000 });
    expect(ruleIds).toEqual(['973.partF.defaultAssumesAllPreferred', '973.partF.areaUnknown']);
  });

  it('uses 8% and 5% for a special preferred enterprise', () => {
    const base = { regimes: [SPFE], statutoryRates: { areaA: 5, other: 8 } };
    expect(build({ ...base, area: { area: 'OTHER' } }).amounts[36]).toEqual({ c8: 1_000_000 });
    expect(build({ ...base, area: { area: 'AREA_A' } }).amounts[36]).toEqual({ c5: 1_000_000 });
  });

  it('emits a cell per filled position and a total per used column, all computed', () => {
    const { cells } = build();
    expect(cells).toEqual([
      { id: 'F.r36.c16', value: 1_000_000, source: 'COMPUTED', computedValue: 1_000_000 },
      { id: 'F.r38.corp', value: 100_000, source: 'COMPUTED', computedValue: 100_000 },
      { id: 'F.total.c16', value: 1_000_000, source: 'COMPUTED', computedValue: 1_000_000 },
      { id: 'F.total.corp', value: 100_000, source: 'COMPUTED', computedValue: 100_000 },
    ]);
  });

  it('leaves row 38 empty when there is no 991 income, and row 36 when there is no taxable income', () => {
    expect(build({ specialTaxableIncomeAmount: 0 }).amounts).toEqual({ 36: { c16: 1_000_000 } });
    expect(build({ taxableIncomeAmount: 0 }).amounts).toEqual({ 38: { corp: 100_000 } });
    expect(build({ taxableIncomeAmount: 0, specialTaxableIncomeAmount: 0 }).cells).toEqual([]);
  });

  it('rounds each row to whole shekels, half away from zero', () => {
    const { amounts, grandTotal } = build({
      taxableIncomeAmount: 1_000_000.4,
      specialTaxableIncomeAmount: 99_999.5,
    });
    expect(amounts).toEqual({ 36: { c16: 1_000_000 }, 38: { corp: 100_000 } });
    expect(grandTotal).toBe(1_100_000);
  });

  it('places no default for a loss, and says it is carried forward', () => {
    const { amounts, cells, issues } = build({
      taxableIncomeAmount: -50_000,
      specialTaxableIncomeAmount: 0,
    });
    expect(amounts).toEqual({});
    expect(cells).toEqual([]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      ruleId: '973.partF.lossYear',
      severity: 'WARNING',
      path: 'F.r36.corp',
    });
    expect(issues[0]?.message).toContain('1214 code 164');
  });

  it('still places the 991 income in a loss year, and a loss that rounds to 0 is no loss', () => {
    expect(build({ taxableIncomeAmount: -50_000 }).amounts).toEqual({ 38: { corp: 100_000 } });
    expect(build({ taxableIncomeAmount: -0.4 }).ruleIds).not.toContain('973.partF.lossYear');
  });

  it('accepts a loss override in row 36', () => {
    const { amounts } = build({
      taxableIncomeAmount: -50_000,
      overrides: { 'F.r36.c16': -50_000 },
    });
    expect(amounts[36]).toEqual({ c16: -50_000 });
  });

  it('warns and places nothing when the regime rate is unknown or has no column', () => {
    for (const other of [null, 9, 23]) {
      const { amounts, ruleIds } = build({ statutoryRates: { areaA: 7.5, other } });
      expect(amounts[36]).toBeUndefined();
      expect(amounts[38]).toEqual({ corp: 100_000 });
      expect(ruleIds).toEqual(['973.partF.noRateColumn']);
    }
  });

  it('refuses the 6% column for row 36, which the form does not allow', () => {
    const { amounts, ruleIds } = build({ statutoryRates: { areaA: 6, other: 6 } });
    expect(amounts[36]).toBeUndefined();
    expect(ruleIds).toEqual(['973.partF.noRateColumn']);
  });
});

describe('DISTRIBUTED', () => {
  const distributed = (areaAShare: number | null, overrides: Partial<PartFInput> = {}) =>
    build({ area: { area: 'DISTRIBUTED', areaAShare }, ...overrides });

  it('splits row 36 between the Area A and the other-area columns by the share', () => {
    const { amounts, totals, grandTotal, ruleIds } = distributed(40);
    expect(amounts[36]).toEqual({ c7_5: 400_000, c16: 600_000 });
    expect(amounts[38]).toEqual({ corp: 100_000 });
    expect(totals).toEqual({ c7_5: 400_000, c16: 600_000, corp: 100_000 });
    expect(grandTotal).toBe(1_100_000);
    expect(ruleIds).toEqual(['973.partF.defaultAssumesAllPreferred']);
  });

  it('gives the rounding remainder to the larger part', () => {
    expect(distributed(35, { taxableIncomeAmount: 101 }).amounts[36]).toEqual({
      c7_5: 35,
      c16: 66,
    });
    expect(distributed(65, { taxableIncomeAmount: 101 }).amounts[36]).toEqual({
      c7_5: 66,
      c16: 35,
    });
    expect(distributed(50, { taxableIncomeAmount: 1_000_001 }).amounts[36]).toEqual({
      c7_5: 500_001,
      c16: 500_000,
    });
  });

  it('splits a special preferred enterprise between 5% and 8%', () => {
    const { amounts } = distributed(25, {
      regimes: [SPFE],
      statutoryRates: { areaA: 5, other: 8 },
    });
    expect(amounts[36]).toEqual({ c5: 250_000, c8: 750_000 });
  });

  it('warns and leaves row 36 empty without a share', () => {
    for (const share of [null, undefined]) {
      const { amounts, ruleIds } = build({ area: { area: 'DISTRIBUTED', areaAShare: share } });
      expect(amounts[36]).toBeUndefined();
      expect(ruleIds).toEqual(['973.partF.distributedShareMissing']);
    }
  });

  it('leaves row 36 empty for an invalid share, which Part A reports (not this rule)', () => {
    for (const share of [-1, 101, 1000, Number.NaN, Number.POSITIVE_INFINITY]) {
      const { amounts, ruleIds } = distributed(share);
      expect(amounts[36]).toBeUndefined();
      expect(ruleIds).toEqual([]);
    }
  });

  it('puts everything in one column for a share of 0 or 100', () => {
    expect(distributed(100).amounts[36]).toEqual({ c7_5: 1_000_000 });
    expect(distributed(0).amounts[36]).toEqual({ c16: 1_000_000 });
    // No rate lookup, so no warning, for a column that gets nothing.
    expect(
      distributed(100, { statutoryRates: { areaA: 7.5, other: null } }).ruleIds,
    ).not.toContain('973.partF.noRateColumn');
  });

  it('reads the share as a percent: 0.4 is not 40%', () => {
    expect(distributed(0.4).amounts[36]).toEqual({ c7_5: 4_000, c16: 996_000 });
  });

  it('omits a part that rounds to zero', () => {
    expect(distributed(30, { taxableIncomeAmount: 1 }).amounts[36]).toEqual({ c16: 1 });
  });
});

describe('technological enterprises: rows 35 to 38', () => {
  // taxable income 1,000,000 outside 991, 100,000 of 991 income; PTE rates 7.5% Area A, 12% other
  const technology = (overrides: Partial<PartFInput> = {}) =>
    build({ regimes: [PTE], nexusRatio: 1, ...overrides });

  it('puts the whole income in row 35 at 12% with a ratio of 100% and no attributions', () => {
    const { amounts, cells, defaultPlaced, defaultWithheldReason, ruleIds } = technology();
    expect(amounts).toEqual({ 35: { c12: 1_000_000 }, 38: { corp: 100_000 } });
    expect(cells.map(cell => cell.id)).toEqual([
      'F.r35.c12',
      'F.r38.corp',
      'F.total.c12',
      'F.total.corp',
    ]);
    expect(defaultPlaced).toBe(true);
    expect(defaultWithheldReason).toBeNull();
    expect(ruleIds).toEqual(['973.partF.technologyDefaultPlaced']);
  });

  it('uses 7.5% in Area A', () => {
    expect(technology({ area: { area: 'AREA_A' } }).amounts[35]).toEqual({ c7_5: 1_000_000 });
  });

  it('uses 12% for an unstated area, like the preferred default', () => {
    expect(technology({ area: { area: null } }).amounts[35]).toEqual({ c12: 1_000_000 });
  });

  it('uses 6% for a special enterprise in either area', () => {
    const rates = { areaA: 6, other: 6 };
    expect(
      technology({ regimes: [SPTE], technologyRates: rates, area: { area: 'OTHER' } }).amounts[35],
    ).toEqual({ c6: 1_000_000 });
    expect(
      technology({ regimes: [SPTE], technologyRates: rates, area: { area: 'AREA_A' } }).amounts[35],
    ).toEqual({ c6: 1_000_000 });
  });

  it('needs no Area A share for a special distributed enterprise (6% in both areas)', () => {
    const result = technology({
      regimes: [SPTE],
      technologyRates: { areaA: 6, other: 6 },
      area: { area: 'DISTRIBUTED', areaAShare: null },
    });
    expect(result.amounts[35]).toEqual({ c6: 1_000_000 });
    expect(result.ruleIds).not.toContain('973.partF.distributedShareMissing');
    expect(result.defaultPlaced).toBe(true);
  });

  it('splits a distributed preferred enterprise by the Area A share, small part rounded', () => {
    const result = technology({
      area: { area: 'DISTRIBUTED', areaAShare: 35 },
      nexusRatio: 0.8,
    });
    // base 1,000,000 × 0.8 = 800,000 → 35% = 280,000 in Area A, the rest at 12%
    expect(result.amounts[35]).toEqual({ c7_5: 280_000, c12: 520_000 });
    expect(result.amounts[38]).toEqual({ corp: 300_000 });
    expect(result.defaultPlaced).toBe(true);
  });

  it('withholds the split of a distributed enterprise without a share', () => {
    const missing = technology({ area: { area: 'DISTRIBUTED', areaAShare: null } });
    expect(missing.amounts[35]).toBeUndefined();
    expect(missing.ruleIds).toContain('973.partF.distributedShareMissing');
    expect(missing.defaultWithheldReason).toBe('SHARE_MISSING');
    const invalid = technology({ area: { area: 'DISTRIBUTED', areaAShare: 120 } });
    expect(invalid.defaultWithheldReason).toBe('SHARE_INVALID');
  });

  it('sends the non-nexus part to row 38 together with the 991 income', () => {
    const { amounts, totals, grandTotal } = technology({ nexusRatio: 0.65 });
    expect(amounts).toEqual({ 35: { c12: 650_000 }, 38: { corp: 450_000 } });
    expect(totals).toEqual({ c12: 650_000, corp: 450_000 });
    expect(grandTotal).toBe(1_100_000);
  });

  it('places everything at the regular rate with a ratio of 0', () => {
    const { amounts, defaultPlaced } = technology({ nexusRatio: 0 });
    expect(amounts).toEqual({ 38: { corp: 1_100_000 } });
    expect(defaultPlaced).toBe(true);
  });

  it('reduces the base by P (row 36) and M (row 37)', () => {
    const { amounts, grandTotal, issues } = technology({
      nexusRatio: 0.5,
      productionAttribution: 200_000,
      marketingAttribution: 100_000,
    });
    // base = 1,000,000 − 200,000 − 100,000 = 700,000; row 35 = 350,000; non-nexus 350,000
    expect(amounts).toEqual({
      35: { c12: 350_000 },
      36: { corp: 200_000 },
      37: { corp: 100_000 },
      38: { corp: 450_000 },
    });
    expect(grandTotal).toBe(1_100_000);
    expect(issues.find(found => found.ruleId === '973.partF.technologyDefaultPlaced')?.message).toContain(
      '50%',
    );
  });

  it('puts P in the preferred rate column when a preferred regime is active too', () => {
    const area = technology({
      regimes: [PFE, PTE],
      area: { area: 'AREA_A' },
      statutoryRates: { areaA: 7.5, other: 16 },
      productionAttribution: 50_000,
    });
    expect(area.amounts[36]).toEqual({ c7_5: 50_000 });
    expect(area.amounts[35]).toEqual({ c7_5: 950_000 });
    const split = technology({
      regimes: [PFE, PTE],
      area: { area: 'DISTRIBUTED', areaAShare: 40 },
      productionAttribution: 50_000,
    });
    expect(split.amounts[36]).toEqual({ c7_5: 20_000, c16: 30_000 });
    expect(split.ruleIds).not.toContain('973.partF.rateRegimeMismatch');
  });

  it('puts P in the special preferred column of an SPFE', () => {
    const result = technology({
      regimes: [SPFE, PTE],
      statutoryRates: { areaA: 5, other: 8 },
      productionAttribution: 50_000,
    });
    expect(result.amounts[36]).toEqual({ c8: 50_000 });
  });

  it('rounds to whole shekels and the rows add up to the income', () => {
    const { amounts, grandTotal } = technology({
      taxableIncomeAmount: 1_000_000.4,
      specialTaxableIncomeAmount: 0,
      nexusRatio: 0.3333,
      productionAttribution: 12_345.6,
      marketingAttribution: 0.4,
    });
    // base = 1,000,000 − 12,346 − 0 = 987,654; row 35 = round(329,...)
    expect(amounts[36]).toEqual({ corp: 12_346 });
    expect(amounts[37]).toBeUndefined();
    expect(amounts[35]?.c12).toBe(Math.round(987_654 * 0.3333));
    expect(grandTotal).toBe(1_000_000);
  });

  it('ignores a negative or non-finite attribution', () => {
    const { amounts } = technology({
      productionAttribution: -5,
      marketingAttribution: Number.NaN,
    });
    expect(amounts).toEqual({ 35: { c12: 1_000_000 }, 38: { corp: 100_000 } });
  });

  describe('no nexus ratio', () => {
    it.each([null, undefined, Number.NaN, -0.1, 1.2])(
      'places no row 35 for a ratio of %s, and warns',
      ratio => {
        const result = technology({ nexusRatio: ratio, productionAttribution: 100_000 });
        expect(result.amounts).toEqual({ 36: { corp: 100_000 }, 38: { corp: 100_000 } });
        expect(result.ruleIds).toEqual(['973.partF.noNexusRatio']);
        expect(result.issues[0]?.severity).toBe('WARNING');
        expect(result.defaultPlaced).toBe(false);
        expect(result.defaultWithheldReason).toBe('NO_NEXUS_RATIO');
      },
    );
  });

  describe('a loss year', () => {
    it('places no default in rows 35 to 37, only row 38, and warns', () => {
      const result = technology({
        taxableIncomeAmount: -50_000,
        productionAttribution: 10_000,
      });
      expect(result.amounts).toEqual({ 38: { corp: 100_000 } });
      expect(result.ruleIds).toEqual(['973.partF.lossYear']);
      expect(result.defaultWithheldReason).toBe('LOSS_YEAR');
    });
  });

  describe('attributions above the income', () => {
    it('places nothing in rows 35 to 37 and warns', () => {
      const result = technology({
        productionAttribution: 700_000,
        marketingAttribution: 400_000,
      });
      expect(result.amounts).toEqual({ 38: { corp: 100_000 } });
      expect(result.ruleIds).toEqual(['973.partF.attributionExceedsIncome']);
      expect(result.defaultWithheldReason).toBe('ATTRIBUTION_EXCEEDS_INCOME');
    });

    it('needs no ratio when P and M equal the income: complete, no noNexusRatio', () => {
      const result = technology({
        nexusRatio: null,
        productionAttribution: 700_000,
        marketingAttribution: 300_000,
      });
      expect(result.amounts).toEqual({
        36: { corp: 700_000 },
        37: { corp: 300_000 },
        38: { corp: 100_000 },
      });
      expect(result.ruleIds).toEqual([]);
      expect(result.defaultPlaced).toBe(true);
      expect(result.defaultWithheldReasons).toEqual([]);
    });

    it('accepts attributions equal to the income: everything is attributed', () => {
      const result = technology({
        productionAttribution: 700_000,
        marketingAttribution: 300_000,
      });
      expect(result.amounts).toEqual({
        36: { corp: 700_000 },
        37: { corp: 300_000 },
        38: { corp: 100_000 },
      });
      expect(result.defaultPlaced).toBe(true);
      expect(result.ruleIds).toEqual([]);
    });
  });

  it('reports a missing share and a missing ratio together, the share once', () => {
    const result = technology({
      nexusRatio: null,
      area: { area: 'DISTRIBUTED', areaAShare: null },
      regimes: [PFE, PTE],
      productionAttribution: 50_000,
    });
    expect(result.defaultWithheldReasons).toEqual(['SHARE_MISSING', 'NO_NEXUS_RATIO']);
    expect(result.defaultWithheldReason).toBe('SHARE_MISSING');
    const missing = technology({
      area: { area: 'DISTRIBUTED', areaAShare: null },
      regimes: [PFE, PTE],
      productionAttribution: 50_000,
    });
    // P (row 36) and row 35 both need the share, the warning is raised once
    expect(missing.ruleIds.filter(id => id === '973.partF.distributedShareMissing')).toHaveLength(1);
    expect(missing.defaultWithheldReasons).toEqual(['SHARE_MISSING']);
  });

  it('warns when a preferred and a technological regime are both active', () => {
    expect(technology({ regimes: [PFE, PTE] }).ruleIds).toContain(
      '973.partF.mixedPreferredAndTechnology',
    );
    expect(technology().ruleIds).not.toContain('973.partF.mixedPreferredAndTechnology');
    expect(build().ruleIds).not.toContain('973.partF.mixedPreferredAndTechnology');
  });

  it('places nothing for a zero income with no attributions', () => {
    const result = technology({ taxableIncomeAmount: 0, specialTaxableIncomeAmount: 0 });
    expect(result.amounts).toEqual({});
    expect(result.defaultPlaced).toBe(true);
    expect(result.ruleIds).toEqual([]);
  });

  it('warns about a rate with no row 35 column', () => {
    const result = technology({ technologyRates: { areaA: 7.5, other: null } });
    expect(result.amounts[35]).toBeUndefined();
    expect(result.ruleIds).toContain('973.partF.noRateColumn');
    expect(result.defaultWithheldReason).toBe('NO_RATE_COLUMN');
  });

  it('recomputes the totals after overrides, and an override replaces the default', () => {
    const { amounts, totals, grandTotal, cells, ruleIds } = technology({
      nexusRatio: 0.65,
      overrides: { 'F.r35.c12': 700_000, 'F.r37.corp': 50_000 },
    });
    expect(amounts).toEqual({
      35: { c12: 700_000 },
      37: { corp: 50_000 },
      38: { corp: 450_000 },
    });
    expect(totals).toEqual({ c12: 700_000, corp: 500_000 });
    expect(grandTotal).toBe(1_200_000);
    expect(cells.find(cell => cell.id === 'F.r35.c12')).toMatchObject({
      value: 700_000,
      computedValue: 650_000,
      source: 'OVERRIDE',
    });
    expect(cells.find(cell => cell.id === 'F.total.c12')).toMatchObject({ value: 700_000 });
    expect(ruleIds).toEqual(['973.partF.technologyDefaultPlaced']);
  });

  it('lets an override fill row 35 when there is no ratio', () => {
    const result = technology({ nexusRatio: null, overrides: { 'F.r35.c12': 900_000 } });
    expect(result.amounts[35]).toEqual({ c12: 900_000 });
    expect(result.cells.find(cell => cell.id === 'F.r35.c12')).toMatchObject({
      source: 'OVERRIDE',
      computedValue: null,
    });
  });

  it('validates the cells it places: the SPTE column needs an SPTE', () => {
    // a 6% rate for a plain PTE is a rate table mistake the validation still catches
    const result = technology({ technologyRates: { areaA: 6, other: 6 } });
    expect(result.ruleIds).toContain('973.partF.specialRateWithoutSpte');
  });
});

describe('a preferred enterprise ignores the attributions', () => {
  it('keeps row 36 whole and warns when the profile has an attribution', () => {
    const result = build({ productionAttribution: 10_000, marketingAttribution: 5_000 });
    expect(result.amounts).toEqual({ 36: { c16: 1_000_000 }, 38: { corp: 100_000 } });
    expect(result.ruleIds).toContain('973.partF.attributionIgnored');
    expect(result.ruleIds).toContain('973.partF.defaultAssumesAllPreferred');
  });

  it('stays silent about an absent or zero attribution', () => {
    expect(build({ productionAttribution: 0, marketingAttribution: null }).ruleIds).not.toContain(
      '973.partF.attributionIgnored',
    );
  });
});

describe('no books (a null taxable income)', () => {
  const noBooks = (overrides: Partial<PartFInput> = {}) =>
    build({ taxableIncomeAmount: null, specialTaxableIncomeAmount: null, ...overrides });

  it('places nothing and raises no loss or default assumption issue', () => {
    const result = noBooks();
    expect(result.cells).toEqual([]);
    expect(result.amounts).toEqual({});
    expect(result.grandTotal).toBe(0);
    expect(result.defaultPlaced).toBe(false);
    expect(result.defaultWithheldReason).toBe('NO_BOOKS');
    expect(result.ruleIds).toEqual([]);
  });

  it('places row 38 only when the 991 income is known', () => {
    const known = build({ taxableIncomeAmount: null });
    expect(known.amounts).toEqual({ 38: { corp: 100_000 } });
    expect(known.defaultWithheldReason).toBe('NO_BOOKS');
    expect(known.ruleIds).toEqual([]);
    // the reverse: a known taxable income with an unknown 991 income places row 36 alone
    const noSpecial = build({ specialTaxableIncomeAmount: null });
    expect(noSpecial.amounts).toEqual({ 36: { c16: 1_000_000 } });
    expect(noSpecial.defaultWithheldReason).toBeNull();
  });

  it('still validates and applies overrides', () => {
    const result = noBooks({ overrides: { 'F.r36.c16': 70_000, 'F.r36.c5': 10 } });
    expect(result.amounts[36]).toEqual({ c16: 70_000, c5: 10 });
    expect(result.cells.find(cell => cell.id === 'F.r36.c16')).toMatchObject({
      value: 70_000,
      source: 'OVERRIDE',
      computedValue: null,
    });
    // 5% is an Area A rate: the validation is unchanged
    expect(result.ruleIds).toContain('973.partF.areaMismatch');
  });

  it('places no technological default and raises nothing for a technology regime', () => {
    const result = noBooks({
      regimes: [PTE],
      nexusRatio: 1,
      productionAttribution: 10_000,
      marketingAttribution: 5_000,
    });
    expect(result.amounts).toEqual({});
    expect(result.ruleIds).toEqual([]);
    expect(result.defaultWithheldReason).toBe('NO_BOOKS');
  });
});

describe('defaultPlaced and row 38', () => {
  const state = (overrides: Partial<PartFInput> = {}) => {
    const { defaultPlaced, defaultWithheldReason, amounts } = build(overrides);
    return { defaultPlaced, defaultWithheldReason, row38: amounts[38] };
  };
  const row38 = { corp: 100_000 };

  it('is true when the default was placed, or there was nothing to place', () => {
    expect(state()).toEqual({ defaultPlaced: true, defaultWithheldReason: null, row38 });
    expect(state({ taxableIncomeAmount: 0 }).defaultPlaced).toBe(true);
    expect(state({ area: { area: 'DISTRIBUTED', areaAShare: 40 } }).defaultPlaced).toBe(true);
  });

  it.each([
    ['a loss year', { taxableIncomeAmount: -50_000 }, 'LOSS_YEAR'],
    ['no nexus ratio', { regimes: [PTE], nexusRatio: null }, 'NO_NEXUS_RATIO'],
    ['a missing share', { area: { area: 'DISTRIBUTED' as const, areaAShare: null } }, 'SHARE_MISSING'],
    ['an invalid share', { area: { area: 'DISTRIBUTED' as const, areaAShare: 150 } }, 'SHARE_INVALID'],
    ['a rate with no column', { statutoryRates: { areaA: 7.5, other: null } }, 'NO_RATE_COLUMN'],
  ] as const)('is false for %s, and row 38 is still placed', (_name, overrides, reason) => {
    expect(state(overrides)).toEqual({
      defaultPlaced: false,
      defaultWithheldReason: reason,
      row38,
    });
  });

  it('reports a half-placed distributed default as withheld', () => {
    expect(
      state({
        area: { area: 'DISTRIBUTED', areaAShare: 40 },
        statutoryRates: { areaA: 7.5, other: null },
      }).defaultWithheldReason,
    ).toBe('NO_RATE_COLUMN');
  });
});

/** The issues above INFO. */
const problems = <T extends { severity: string }>(issues: readonly T[]) =>
  issues.filter(found => found.severity !== 'INFO');

describe('Part F overrides and totals', () => {
  it('replaces a cell, keeps its computed value, and recomputes the totals', () => {
    const { cells, amounts, totals, grandTotal } = build({
      overrides: { 'F.r36.c16': 900_000, 'F.r38.corp': 200_000 },
    });
    expect(cells.find(cell => cell.id === 'F.r36.c16')).toEqual({
      id: 'F.r36.c16',
      value: 900_000,
      source: 'OVERRIDE',
      computedValue: 1_000_000,
    });
    expect(amounts).toEqual({ 36: { c16: 900_000 }, 38: { corp: 200_000 } });
    expect(totals).toEqual({ c16: 900_000, corp: 200_000 });
    expect(grandTotal).toBe(1_100_000);
    expect(cells.find(cell => cell.id === 'F.total.c16')).toEqual({
      id: 'F.total.c16',
      value: 900_000,
      source: 'COMPUTED',
      computedValue: 1_000_000,
    });
  });

  it('moves an amount to another allowed column by overriding both cells', () => {
    const { amounts, totals, ruleIds } = build({
      overrides: { 'F.r36.c16': 0, 'F.r36.corp': 1_000_000 },
    });
    expect(amounts[36]).toEqual({ c16: 0, corp: 1_000_000 });
    expect(totals.c16).toBe(0);
    expect(totals.corp).toBe(1_100_000);
    expect(ruleIds).toEqual(['973.partF.defaultAssumesAllPreferred']);
  });

  it('flags 12% in row 36, which the form crosses out, and still counts it', () => {
    const { totals, issues } = build({ overrides: { 'F.r36.c12': 10 } });
    expect(totals.c12).toBe(10);
    expect(problems(issues)).toEqual([
      expect.objectContaining({ ruleId: '973.partF.disallowedCell', path: 'F.r36.c12' }),
    ]);
  });

  it('flags an override in a cell the form does not allow, and still counts it', () => {
    const { totals, issues } = build({ overrides: { 'F.r37.c5': 10 } });
    expect(totals.c5).toBe(10);
    expect(problems(issues)).toEqual([
      expect.objectContaining({ ruleId: '973.partF.disallowedCell', path: 'F.r37.c5' }),
    ]);
  });

  it('flags row 35 and 37 overrides for a preferred enterprise', () => {
    const { issues } = build({ overrides: { 'F.r35.c12': 10, 'F.r37.corp': 10 } });
    expect(problems(issues).map(found => found.ruleId)).toEqual([
      '973.partF.rowNotApplicable',
      '973.partF.rowNotApplicable',
    ]);
  });

  it('always computes a total: an override of it is not applied', () => {
    const { cells, totals, grandTotal } = build({ overrides: { 'F.total.corp': 150_000 } });
    expect(cells.find(cell => cell.id === 'F.total.corp')).toMatchObject({
      value: 100_000,
      source: 'COMPUTED',
      computedValue: 100_000,
    });
    expect(totals.corp).toBe(100_000);
    expect(grandTotal).toBe(1_100_000);
  });

  it('shows the effect of an overridden cell in its total, not as an override of the total', () => {
    const { cells, totals } = build({ overrides: { 'F.r38.corp': 150_000 } });
    expect(cells.find(cell => cell.id === 'F.total.corp')).toMatchObject({
      value: 150_000,
      source: 'COMPUTED',
      computedValue: 100_000,
    });
    expect(totals.corp).toBe(150_000);
  });

  it('ignores a text override of a numeric cell', () => {
    expect(build({ overrides: { 'F.r36.c16': 'מעל 75' } }).amounts[36]).toEqual({ c16: 1_000_000 });
  });
});

describe('reconcilePartFTotal', () => {
  const reconcile = (partFTotal: number, tolerance?: number) =>
    reconcilePartFTotal({
      partFTotal,
      taxableIncomeAmount: 1_000_000,
      specialTaxableIncomeAmount: 100_000,
      tolerance,
    });

  it('accepts a total equal to taxableIncomeAmount plus the 991 income', () => {
    expect(reconcile(1_100_000)).toEqual({
      expected: 1_100_000,
      difference: 0,
      withinTolerance: true,
      skipped: false,
      issues: [],
    });
  });

  it('skips the comparison with one INFO issue naming the reason, never a mismatch', () => {
    const result = reconcilePartFTotal({
      partFTotal: 100_000,
      taxableIncomeAmount: -5000,
      specialTaxableIncomeAmount: 100_000,
      skipReason: 'LOSS_YEAR',
    });
    expect(result.skipped).toBe(true);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({
      ruleId: '973.partF.reconciliationSkipped',
      severity: 'INFO',
      path: 'F.total',
    });
    expect(result.issues[0]!.message).toContain('loss');
  });

  it('accepts a difference up to and including the tolerance, in both directions', () => {
    expect(PART_F_RECONCILIATION_TOLERANCE).toBe(1);
    expect(reconcile(1_100_001).withinTolerance).toBe(true);
    expect(reconcile(1_099_999).withinTolerance).toBe(true);
    expect(reconcile(1_100_002).withinTolerance).toBe(false);
    expect(reconcile(1_099_998).withinTolerance).toBe(false);
  });

  it('warns beyond the tolerance, with the difference', () => {
    const result = reconcile(1_000_000);
    expect(result.difference).toBe(-100_000);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({
      ruleId: '973.partF.totalMismatch',
      severity: 'WARNING',
      path: 'F.total',
    });
  });

  it('takes a tolerance of its own', () => {
    expect(reconcile(1_100_050, 100).withinTolerance).toBe(true);
    expect(reconcile(1_100_001, 0).withinTolerance).toBe(false);
  });

  it('matches the default split of the same figures', () => {
    const built = build({ taxableIncomeAmount: 1_234_567.49, specialTaxableIncomeAmount: 7_654.4 });
    const result = reconcilePartFTotal({
      partFTotal: built.grandTotal,
      taxableIncomeAmount: 1_234_567.49,
      specialTaxableIncomeAmount: 7_654.4,
    });
    expect(result.withinTolerance).toBe(true);
  });

  it('is off by more than the default tolerance when a row could not be placed', () => {
    const built = build({ statutoryRates: { areaA: 7.5, other: null } });
    expect(
      reconcilePartFTotal({
        partFTotal: built.grandTotal,
        taxableIncomeAmount: 1_000_000,
        specialTaxableIncomeAmount: 100_000,
      }).issues.map(found => found.ruleId),
    ).toEqual(['973.partF.totalMismatch']);
  });
});
