import { describe, expect, it } from 'vitest';
import {
  buildForm973,
  CHECKBOX_CHECKED,
  PART_A_CELLS,
  type Form973Input,
  type Form973RegimeFamily,
} from '../index.js';
import {
  benefitedAsset,
  flatPartBInput,
  partAInput,
  partBInput,
  partEInput,
  partFInput,
  PFE,
  PTE,
  SPFE,
  SPTE,
} from './fixtures.js';

const RND_LINE = {
  chargeId: 'charge-1',
  taxCategoryId: 'tc-development',
  taxCategoryName: 'פיתוח',
  sortCode: 920,
  counterpartyId: null,
  date: '2023-03-15',
  amount: 1000,
};

/** A preferred enterprise outside Area A in 2024, built from the part fixtures. */
function input(overrides: Partial<Form973Input> = {}): Form973Input {
  const { taxYear, regimes, area, ...partA } = partAInput();
  const { taxableIncomeAmount, specialTaxableIncomeAmount, statutoryRates, technologyRates } =
    partFInput();
  void regimes;
  return {
    taxYear,
    regimes: [PFE],
    area,
    partA,
    partE: partEInput().rows,
    partF: { taxableIncomeAmount, specialTaxableIncomeAmount, statutoryRates, technologyRates },
    // one active asset, so a technological enterprise raises no Part C issue
    partC: { assets: [benefitedAsset()] },
    // one R&D line, so a technological enterprise raises no Part D issue
    partD: { lines: [RND_LINE] },
    declaration: { signerName: 'דנה דוגמה', signerRole: 'מנהלת כספים', signedOn: '2025-07-01' },
    ...overrides,
  };
}

const ids = (cells: readonly { id: string }[]) => cells.map(cell => cell.id);

describe('buildForm973', () => {
  it('builds the whole stage 1 form from one input', () => {
    const form = buildForm973(input());
    expect(form.taxYear).toBe(2024);
    expect(form.version).toBe('2021-10');
    expect(form.applicableParts.parts.A).toBe('AVAILABLE');
    expect(form.applicableParts.parts.B).toBe('NOT_APPLICABLE');
    expect(form.issues.map(found => found.ruleId)).toEqual([
      '973.partF.defaultAssumesAllPreferred',
    ]);
    expect(form.cells).toEqual([
      ...form.parts.A,
      ...form.parts.E,
      ...form.parts.F,
      ...form.parts.DECLARATION,
    ]);
  });

  it('has the title year, Part A, 16 Part E cells, Part F and the declaration', () => {
    const form = buildForm973(input());
    expect(form.parts.A[0]).toMatchObject({ id: 'A.taxYear', value: 2024 });
    expect(form.parts.A).toHaveLength(1 + 5 + 2 + 2 + 2 + 2 + 2 + 1);
    expect(form.parts.E).toHaveLength(16);
    expect(ids(form.parts.F)).toEqual([
      'F.r36.c16',
      'F.r38.corp',
      'F.total.c16',
      'F.total.corp',
    ]);
    expect(ids(form.parts.DECLARATION)).toEqual([
      'DECLARATION.date',
      'DECLARATION.name',
      'DECLARATION.role',
    ]);
    expect(form.parts.DECLARATION[0]?.value).toBe('01/07/2025');
  });

  it('exposes the derived figures and the reconciliation', () => {
    const form = buildForm973(input());
    expect(form.partE?.[31]).toMatchObject({ baseline: 11, year: 20 });
    expect(form.partF).toEqual({
      amounts: { 36: { c16: 1_000_000 }, 38: { corp: 100_000 } },
      totals: { c16: 1_000_000, corp: 100_000 },
      grandTotal: 1_100_000,
    });
    expect(form.reconciliation).toMatchObject({ expected: 1_100_000, withinTolerance: true });
  });

  it('shares the development area between Parts A and F', () => {
    const form = buildForm973(input({ area: { area: 'DISTRIBUTED', areaAShare: 40 } }));
    expect(form.parts.A.find(cell => cell.id === PART_A_CELLS.areaA)?.value).toBe(CHECKBOX_CHECKED);
    expect(form.partF?.amounts[36]).toEqual({ c7_5: 400_000, c16: 600_000 });
  });

  it('reports an unknown tax year and builds no cells', () => {
    const form = buildForm973(input({ taxYear: 2010 }));
    expect(form.version).toBeNull();
    expect(form.cells).toEqual([]);
    expect(form.partE).toBeNull();
    expect(form.partF).toBeNull();
    expect(form.reconciliation).toBeNull();
    expect(form.issues.map(found => found.ruleId)).toEqual(['973.version.unknownYear']);
    expect(form.applicableParts.parts.A).toBe('AVAILABLE');
  });

  it('adds the regime issue when no regime is active', () => {
    const form = buildForm973(input({ regimes: [] }));
    expect(form.issues.map(found => found.ruleId)).toContain('973.regime.noneActive');
    expect(form.applicableParts.noRegime).toBe(true);
  });

  it('orders the issues: year, regime, overrides, A, E, F, reconciliation', () => {
    const form = buildForm973(
      input({
        regimes: [],
        overrides: { 'A.nope': 1 },
        area: { area: null },
        partE: partEInput({ 31: { baselineYear1: 0, baselineYear2: 0, taxYear: 5 } }).rows,
        partF: { ...input().partF, taxableIncomeAmount: -5 },
      }),
    );
    expect(form.issues.map(found => found.ruleId)).toEqual([
      '973.regime.noneActive',
      '973.override.unknownCell',
      '973.partA.areaUnanswered',
      '973.partE.zeroBaseline',
      '973.partF.lossYear',
      '973.partF.reconciliationSkipped',
    ]);
  });

  it('passes the Part E salary coverage to Part E', () => {
    const form = buildForm973(
      input({ partECoverage: { taxYear: { year: 2024, monthsCovered: 7 } } }),
    );
    const found = form.issues.filter(issue => issue.ruleId === '973.partE.partialYear');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ path: 'E.r31.year', part: 'E' });
    expect(found[0]!.message).toContain('7 of 12 months of 2024');
    // Without coverage, or with an override of the cells, nothing is raised.
    expect(buildForm973(input()).issues.map(issue => issue.ruleId)).not.toContain(
      '973.partE.partialYear',
    );
    const overridden = buildForm973(
      input({
        partECoverage: { taxYear: { year: 2024, monthsCovered: 7 } },
        overrides: Object.fromEntries([31, 32, 33, 34].map(row => [`E.r${row}.year`, 5])),
      }),
    );
    expect(overridden.issues.map(issue => issue.ruleId)).not.toContain('973.partE.partialYear');
  });

  describe('reconciliation of a withheld row 36 default', () => {
    const loss = () => input({ partF: { ...input().partF, taxableIncomeAmount: -50_000 } });

    it('is skipped with one INFO issue, never a mismatch', () => {
      const form = buildForm973(loss());
      expect(form.reconciliation?.skipped).toBe(true);
      const ruleIds = form.issues.map(found => found.ruleId);
      expect(ruleIds).toEqual(['973.partF.lossYear', '973.partF.reconciliationSkipped']);
      // Row 38 is placed all the same.
      expect(form.partF?.amounts).toEqual({ 38: { corp: 100_000 } });
    });

    it('is skipped for a missing share', () => {
      const noShare = buildForm973(input({ area: { area: 'DISTRIBUTED', areaAShare: null } }));
      expect(noShare.issues.map(found => found.ruleId)).toContain(
        '973.partF.reconciliationSkipped',
      );
      expect(noShare.issues.map(found => found.ruleId)).not.toContain('973.partF.totalMismatch');
    });

    it('is enforced again when an override fills row 36', () => {
      const exact = buildForm973({ ...loss(), overrides: { 'F.r36.c16': -50_000 } });
      expect(exact.reconciliation).toMatchObject({ skipped: false });
      expect(exact.issues.map(found => found.ruleId)).not.toContain(
        '973.partF.reconciliationSkipped',
      );
      const off = buildForm973({ ...loss(), overrides: { 'F.r36.c16': 5_000 } });
      expect(off.issues.map(found => found.ruleId)).toContain('973.partF.totalMismatch');
    });

    it('is not skipped when the default was placed', () => {
      expect(buildForm973(input()).reconciliation?.skipped).toBe(false);
    });
  });

  describe('reconciliation of a technological default', () => {
    // 1,000,000 outside 991 and 100,000 of 991 income; no Part D ratio unless a profile gives one
    const technology = (extra: Partial<Form973Input> = {}) =>
      input({
        regimes: [PTE],
        partD: { lines: [{ ...RND_LINE, sortCode: 920 }] },
        ...extra,
      });
    const withoutRatio = (extra: Partial<Form973Input> = {}) =>
      technology({ partC: { assets: [] }, ...extra });
    const ruleIds = (form: ReturnType<typeof buildForm973>) => form.issues.map(found => found.ruleId);

    it('without a nexus ratio is skipped until both row 35 and row 38 are overridden', () => {
      const none = buildForm973(withoutRatio());
      expect(none.partF?.amounts[35]).toBeUndefined();
      expect(none.reconciliation?.skipped).toBe(true);
      expect(ruleIds(none)).toEqual(
        expect.arrayContaining(['973.partF.noNexusRatio', '973.partF.reconciliationSkipped']),
      );
      const onlyRow35 = buildForm973(withoutRatio({ overrides: { 'F.r35.c7_5': 900_000 } }));
      expect(onlyRow35.reconciliation?.skipped).toBe(true);
      const onlyRow38 = buildForm973(withoutRatio({ overrides: { 'F.r38.corp': 1_100_000 } }));
      expect(onlyRow38.reconciliation?.skipped).toBe(true);
      const both = buildForm973(
        withoutRatio({ overrides: { 'F.r35.c7_5': 1_000_000, 'F.r38.corp': 100_000 } }),
      );
      expect(both.reconciliation?.skipped).toBe(false);
      expect(ruleIds(both)).not.toContain('973.partF.reconciliationSkipped');
      expect(ruleIds(both)).not.toContain('973.partF.totalMismatch');
    });

    it('in a loss year is re-enabled by an override of any row 35 to 38', () => {
      const loss = (overrides?: Record<string, number>) =>
        technology({
          partF: { ...input().partF, taxableIncomeAmount: -50_000 },
          ...(overrides ? { overrides } : {}),
        });
      expect(buildForm973(loss()).reconciliation?.skipped).toBe(true);
      expect(buildForm973(loss({ 'F.r35.c7_5': -50_000 })).reconciliation?.skipped).toBe(false);
      expect(buildForm973(loss({ 'F.r37.corp': 5 })).reconciliation?.skipped).toBe(false);
      expect(buildForm973(loss({ 'F.r38.corp': 100_000 })).reconciliation?.skipped).toBe(false);
    });

    it('with attributions above the income is skipped, then re-enabled by an override', () => {
      const above = (overrides?: Record<string, number>) =>
        technology({
          partF: { ...input().partF, productionAttribution: 2_000_000 },
          ...(overrides ? { overrides } : {}),
        });
      const form = buildForm973(above());
      expect(ruleIds(form)).toContain('973.partF.attributionExceedsIncome');
      expect(form.reconciliation?.skipped).toBe(true);
      expect(buildForm973(above({ 'F.r35.c7_5': 1_000_000 })).reconciliation?.skipped).toBe(false);
    });

    it('with two reasons needs every one covered', () => {
      const both = (overrides?: Record<string, number>) =>
        withoutRatio({
          area: { area: 'DISTRIBUTED', areaAShare: null },
          partF: { ...input().partF, productionAttribution: 50_000 },
          regimes: [PFE, PTE],
          ...(overrides ? { overrides } : {}),
        });
      const none = buildForm973(both());
      expect(none.reconciliation?.skipped).toBe(true);
      const skipped = none.issues.find(found => found.ruleId === '973.partF.reconciliationSkipped');
      expect(skipped?.message).toContain('nexus ratio');
      expect(skipped?.message).toContain('Area A share');
      // rows 35 and 38 cover the missing ratio, and row 35 also covers the share
      expect(
        buildForm973(both({ 'F.r35.c12': 900_000, 'F.r38.corp': 200_000 })).reconciliation?.skipped,
      ).toBe(false);
      // row 36 only covers the share, not the ratio
      expect(buildForm973(both({ 'F.r36.c16': 50_000 })).reconciliation?.skipped).toBe(true);
    });

    it('notes that an override of row 36 or 37 does not change the base of row 35', () => {
      const plain = buildForm973(technology());
      expect(ruleIds(plain)).not.toContain('973.partF.attributionOverridden');
      const overridden = buildForm973(technology({ overrides: { 'F.r37.corp': 5_000 } }));
      const note = overridden.issues.find(found => found.ruleId === '973.partF.attributionOverridden');
      expect(note).toMatchObject({ severity: 'INFO', path: 'F.r37.corp' });
      expect(overridden.partF?.amounts[35]).toEqual(plain.partF?.amounts[35]);
      // a preferred enterprise has no attribution to speak of
      const preferred = buildForm973(input({ overrides: { 'F.r36.c16': 5_000 } }));
      expect(ruleIds(preferred)).not.toContain('973.partF.attributionOverridden');
    });
  });

  describe('no books (a null taxable income)', () => {
    const noBooks = (extra: Partial<Form973Input> = {}) =>
      input({
        partF: { ...input().partF, taxableIncomeAmount: null, specialTaxableIncomeAmount: null },
        ...extra,
      });

    it('has no reconciliation and no reconciliation issue', () => {
      const form = buildForm973(noBooks());
      expect(form.reconciliation).toBeNull();
      expect(form.issues.map(found => found.ruleId)).toEqual([]);
      expect(form.partF?.grandTotal).toBe(0);
      expect(form.parts.F).toEqual([]);
    });

    it('stays unreconciled when row 36 is overridden', () => {
      const form = buildForm973(noBooks({ overrides: { 'F.r36.c16': 900_000 } }));
      expect(form.reconciliation).toBeNull();
      const ruleIds = form.issues.map(found => found.ruleId);
      expect(ruleIds).not.toContain('973.partF.totalMismatch');
      expect(ruleIds).not.toContain('973.partF.reconciliationSkipped');
      expect(form.partF?.grandTotal).toBe(900_000);
    });

    it('gives a technology regime no Part F issue and no reconciliation INFO', () => {
      const form = buildForm973(noBooks({ regimes: [PTE] }));
      expect(form.reconciliation).toBeNull();
      expect(form.issues.map(found => found.ruleId).filter(id => id.startsWith('973.partF.'))).toEqual(
        [],
      );
    });

    it('does not reconcile when only the 991 income is unknown', () => {
      const form = buildForm973(
        input({ partF: { ...input().partF, specialTaxableIncomeAmount: null } }),
      );
      expect(form.reconciliation).toBeNull();
      expect(form.partF?.amounts).toEqual({ 36: { c16: 1_000_000 } });
    });
  });

  describe('field 2 overrides', () => {
    it('reach the Part F area checks and the default split', () => {
      // The profile says outside Area A; the override ticks Area A only.
      const form = buildForm973(
        input({ overrides: { [PART_A_CELLS.areaA]: CHECKBOX_CHECKED, [PART_A_CELLS.otherArea]: '☐' } }),
      );
      expect(form.partF?.amounts[36]).toEqual({ c7_5: 1_000_000 });
      expect(form.issues.map(found => found.ruleId)).not.toContain('973.partF.areaMismatch');
    });

    it('make a distributed enterprise of an override of both boxes', () => {
      const form = buildForm973(
        input({
          area: { area: 'AREA_A', areaAShare: 25 },
          overrides: { [PART_A_CELLS.otherArea]: CHECKBOX_CHECKED },
        }),
      );
      expect(form.partF?.amounts[36]).toEqual({ c7_5: 250_000, c16: 750_000 });
    });

    it('leave the input area alone when no box is overridden', () => {
      const form = buildForm973(input({ overrides: { 'A.address': 'כתובת' } }));
      expect(form.partF?.amounts[36]).toEqual({ c16: 1_000_000 });
    });
  });

  describe('overrides', () => {
    it('apply across Parts A, E, F and the declaration', () => {
      const form = buildForm973(
        input({
          overrides: {
            'A.address': 'כתובת אחרת',
            'E.r31.baseline': 10,
            'F.r36.c16': 900_000,
            'DECLARATION.name': 'שם אחר',
          },
        }),
      );
      const byId = new Map(form.cells.map(cell => [cell.id, cell]));
      expect(byId.get('A.address')).toMatchObject({ value: 'כתובת אחרת', source: 'OVERRIDE' });
      expect(byId.get('E.r31.baseline')).toMatchObject({ value: 10, source: 'OVERRIDE' });
      expect(byId.get('E.r31.changeAmount')?.value).toBe(10);
      expect(byId.get('F.r36.c16')).toMatchObject({ value: 900_000, source: 'OVERRIDE' });
      expect(byId.get('DECLARATION.name')).toMatchObject({ value: 'שם אחר', source: 'OVERRIDE' });
      expect(form.reconciliation?.difference).toBe(-100_000);
      expect(form.issues.map(found => found.ruleId)).toContain('973.partF.totalMismatch');
    });

    it('report invalid ones and ignore them', () => {
      const form = buildForm973(
        input({ overrides: { 'E.r31.baseline': 'מעל 75', 'F.r36.c16': 'x', 'A.nope': 1 } }),
      );
      expect(form.cells.every(cell => cell.source !== 'OVERRIDE')).toBe(true);
      expect(form.issues.map(found => found.ruleId)).toEqual([
        '973.override.invalidValue',
        '973.override.invalidValue',
        '973.override.unknownCell',
        '973.partF.defaultAssumesAllPreferred',
      ]);
    });

    it('accept boolean-ish text on a checkbox', () => {
      const form = buildForm973(input({ overrides: { [PART_A_CELLS.areaA]: 'true' } }));
      expect(form.parts.A.find(cell => cell.id === PART_A_CELLS.areaA)).toMatchObject({
        value: CHECKBOX_CHECKED,
        source: 'OVERRIDE',
      });
      expect(form.issues.map(found => found.ruleId)).not.toContain('973.override.invalidValue');
    });
  });

  describe('regime families', () => {
    const families: [string, Form973RegimeFamily[]][] = [
      ['PFE', [PFE]],
      ['SPFE', [SPFE]],
      ['PTE', [PTE]],
      ['SPTE', [SPTE]],
    ];

    it.each(families)('%s builds a form with the matching applicability', (_name, regimes) => {
      const form = buildForm973(
        input({
          regimes,
          partA: { ...input().partA, groupRevenueBillions: 12 },
          partF: { ...input().partF, statutoryRates: { areaA: 5, other: 8 } },
        }),
      );
      const technology = regimes.some(family => family.technology);
      expect(form.applicableParts.parts.B).toBe(technology ? 'NOT_YET_COMPUTED' : 'NOT_APPLICABLE');
      expect(form.applicableParts.parts.D).toBe(technology ? 'AVAILABLE' : 'NOT_APPLICABLE');
      expect(form.applicableParts.partFRows[35]).toBe(technology ? 'AVAILABLE' : 'NOT_APPLICABLE');
      expect(form.applicableParts.partFRows[37]).toBe(technology ? 'AVAILABLE' : 'NOT_APPLICABLE');
      expect(form.parts.E).toHaveLength(16);
    });
  });
});

describe('buildForm973 with Part B', () => {
  /** A technological enterprise: the stage 1 input with Part B's figures. */
  function technological(overrides: Partial<Form973Input> = {}): Form973Input {
    const { taxYear: _taxYear, regimes: _regimes, facts: _facts, overrides: _o, ...partB } = partBInput();
    void [_taxYear, _regimes, _facts, _o];
    return input({ regimes: [PTE], partB, ...overrides });
  }

  it('builds Part B after Part A and marks it available', () => {
    const form = buildForm973(technological());
    expect(form.applicableParts.parts.B).toBe('AVAILABLE');
    expect(form.parts.B).toHaveLength(27);
    expect(form.cells).toEqual([
      ...form.parts.A,
      ...form.parts.B,
      ...form.parts.C,
      ...form.parts.D,
      ...form.parts.E,
      ...form.parts.F,
      ...form.parts.DECLARATION,
    ]);
    expect(form.partB?.eligibility.status).toBe('ELIGIBLE');
    expect(form.partB?.values[12]).toEqual({ avg: 12.5 });
  });

  it('puts the Part B issues after those of Part A and before those of Part E', () => {
    const form = buildForm973(
      technological({
        area: { area: null },
        partE: partEInput({ 31: { baselineYear1: 0, baselineYear2: 0, taxYear: 5 } }).rows,
      }),
    );
    const ids = form.issues.map(found => found.ruleId);
    expect(ids.indexOf('973.partA.areaUnanswered')).toBeLessThan(
      ids.indexOf('973.partB.eligibleBy'),
    );
    expect(ids.indexOf('973.partB.eligibleBy')).toBeLessThan(ids.indexOf('973.partE.zeroBaseline'));
  });

  it('is the stage 1 form, with Part B not computed, when no Part B figures are given', () => {
    const withoutPartB = buildForm973(input({ regimes: [PTE] }));
    expect(withoutPartB.applicableParts.parts.B).toBe('NOT_YET_COMPUTED');
    expect(withoutPartB.parts.B).toEqual([]);
    expect(withoutPartB.partB).toBeNull();
    expect(withoutPartB.cells.filter(found => found.id.startsWith('B.'))).toEqual([]);
    expect(buildForm973(input({ regimes: [PTE], partB: null }))).toEqual(withoutPartB);
    // the other parts are exactly what they are with Part B's figures
    const withPartB = buildForm973(technological());
    expect(withPartB.parts.A).toEqual(withoutPartB.parts.A);
    expect(withPartB.parts.E).toEqual(withoutPartB.parts.E);
    expect(withPartB.parts.F).toEqual(withoutPartB.parts.F);
    expect(withPartB.issues.filter(found => found.part !== 'B')).toEqual(withoutPartB.issues);
  });

  it.each([
    ['a preferred enterprise', [PFE]],
    ['no regime', []],
  ])('crosses Part B out for %s, whatever figures are given', (_name, regimes) => {
    const form = buildForm973(technological({ regimes }));
    expect(form.parts.B).toEqual([]);
    expect(form.partB).toBeNull();
    expect(form.applicableParts.parts.B).toBe('NOT_APPLICABLE');
    expect(form.issues.filter(found => found.part === 'B')).toEqual([]);
  });

  describe('overrides of Part B cells when Part B is not built', () => {
    const overrides = { 'B.r10.avg': 5_000_000 };

    it('says so when no Part B figures were given', () => {
      const form = buildForm973(input({ regimes: [PTE], overrides }));
      const found = form.issues.filter(issue => issue.ruleId === '973.partB.overrideNotApplied');
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ severity: 'INFO', part: 'B', path: 'B.r10.avg' });
      expect(found[0]!.message).toContain('no Part B figures');
    });

    it('says so for an enterprise with no technological regime, whatever figures are given', () => {
      const form = buildForm973(technological({ regimes: [PFE], overrides }));
      const found = form.issues.filter(issue => issue.ruleId === '973.partB.overrideNotApplied');
      expect(found).toHaveLength(1);
      expect(found[0]!.message).toContain('no technological regime');
    });

    it('says nothing when Part B is built, or when no Part B cell is overridden', () => {
      const ruleIds = (form: ReturnType<typeof buildForm973>) =>
        form.issues.map(issue => issue.ruleId);
      expect(ruleIds(buildForm973(technological({ overrides })))).not.toContain(
        '973.partB.overrideNotApplied',
      );
      expect(ruleIds(buildForm973(input({ regimes: [PFE] })))).not.toContain(
        '973.partB.overrideNotApplied',
      );
      expect(
        ruleIds(buildForm973(input({ regimes: [PFE], overrides: { 'A.companyName': 'שם אחר' } }))),
      ).not.toContain('973.partB.overrideNotApplied');
    });
  });

  it('keeps the verdict open only for a request to the Innovation Authority or to an unrecorded authority', () => {
    // the flat enterprise passes the R&D test only: no alternative holds, there is no approval
    const { taxYear: _t, regimes: _r, facts: _f, overrides: _o, ...flat } = flatPartBInput();
    void [_t, _r, _f, _o];
    const base = technological({ partB: flat });
    const requested = (authority: 'INNOVATION_AUTHORITY' | 'TAX_AUTHORITY') =>
      buildForm973({
        ...base,
        partA: { ...base.partA, approval: { status: 'REQUESTED', authority } },
      }).partB!.eligibility;
    expect(requested('TAX_AUTHORITY').status).toBe('NOT_ELIGIBLE');
    expect(requested('TAX_AUTHORITY').tests.INNOVATION_AUTHORITY_APPROVAL.status).toBe('FAILS');
    expect(requested('INNOVATION_AUTHORITY').status).toBe('UNDETERMINED');
    // an authority that is not recorded may be the Innovation Authority
    const unrecorded = buildForm973({
      ...base,
      partA: { ...base.partA, approval: { status: 'REQUESTED', authority: null } },
    }).partB!.eligibility;
    expect(unrecorded.status).toBe('UNDETERMINED');
    expect(unrecorded.tests.INNOVATION_AUTHORITY_APPROVAL.detail).toContain('not recorded');
    expect(requested('INNOVATION_AUTHORITY').tests.INNOVATION_AUTHORITY_APPROVAL.status).toBe(
      'UNKNOWN',
    );
  });

  it('builds nothing for a year without a layout', () => {
    const form = buildForm973(technological({ taxYear: 2010 }));
    expect(form.parts.B).toEqual([]);
    expect(form.partB).toBeNull();
  });

  it('reads fields 3 and 4 from the final Part A cells', () => {
    const flatInput = technological();
    const noAlternative = {
      ...flatInput.partB!,
      years: partBInput({
        years: Object.fromEntries(
          [2020, 2021, 2022, 2023, 2024].map(year => [
            year,
            { revenue: 12_000_000, rdExpenses: year < 2024 ? 1_200_000 : null, headcount: 60 },
          ]),
        ),
        rdEmployees: 6,
      }).years,
      rdEmployees: 6,
    };
    const base = technological({ partB: noAlternative });
    expect(buildForm973(base).partB?.eligibility.status).toBe('NOT_ELIGIBLE');
    // the venture capital year of Part A is field 4
    const vc = buildForm973({ ...base, partA: { ...base.partA, vcInvestmentYear: 2021 } });
    expect(vc.partB?.eligibility.status).toBe('ELIGIBLE');
    expect(vc.partB?.eligibility.eligibleBy).toEqual(['RD_RATIO', 'VENTURE_CAPITAL']);
    // an override of the field 4 box counts, as the form prints it
    const overridden = buildForm973({ ...base, overrides: { 'A.f4.status': 'כן' } });
    expect(overridden.partB?.eligibility.status).toBe('ELIGIBLE');
    // the Innovation Authority approval of field 3
    const approved = buildForm973({
      ...base,
      partA: {
        ...base.partA,
        approval: { status: 'RECEIVED', authority: 'INNOVATION_AUTHORITY' },
      },
    });
    expect(approved.partB?.eligibility.eligibleBy).toEqual(['INNOVATION_AUTHORITY_APPROVAL']);
    const otherAuthority = buildForm973({
      ...base,
      partA: { ...base.partA, approval: { status: 'RECEIVED', authority: 'TAX_AUTHORITY' } },
    });
    expect(otherAuthority.partB?.eligibility.status).toBe('NOT_ELIGIBLE');
  });

  it('applies the overrides of the profile to Part B, and reports an invalid one', () => {
    const form = buildForm973(
      technological({
        overrides: { 'B.r10.yMinus3': 11_000_000, 'B.r12.avg': 'not a rate', 'B.r11.year': 1 },
      }),
    );
    expect(form.parts.B.find(cell => cell.id === 'B.r10.yMinus3')).toMatchObject({
      value: 11_000_000,
      source: 'OVERRIDE',
    });
    expect(form.parts.B.find(cell => cell.id === 'B.r12.avg')).toMatchObject({
      source: 'COMPUTED',
    });
    expect(form.issues.map(found => found.ruleId)).toEqual(
      expect.arrayContaining(['973.override.invalidValue', '973.override.unknownCell']),
    );
  });
});

describe('buildForm973: Part D', () => {
  it('builds Part D for a technological enterprise and exports the nexus ratio', () => {
    const form = buildForm973(input({ regimes: [PTE] }));
    expect(form.applicableParts.parts.D).toBe('AVAILABLE');
    expect(form.parts.D).toHaveLength(40);
    expect(form.cells.filter(cell => cell.id.startsWith('D.'))).toEqual(form.parts.D);
    expect(form.partD).toMatchObject({ nexusRatio: 1, qualifyingRd: 1000, totalRd: 1000 });
    expect(form.issues.map(found => found.ruleId)).not.toContain('973.partD.notComputed');
  });

  it('reports Part D as not computed when the loader gave no lines', () => {
    const { partD, ...withoutBooks } = input({ regimes: [PTE] });
    void partD;
    const form = buildForm973(withoutBooks);
    expect(form.partD?.nexusRatio).toBeNull();
    expect(form.issues.map(found => found.ruleId)).toContain('973.partD.notComputed');
  });

  it('crosses out Part D for a preferred enterprise: no cells, no part, no issue', () => {
    const form = buildForm973(input({ partD: { lines: [RND_LINE] } }));
    expect(form.applicableParts.parts.D).toBe('NOT_APPLICABLE');
    expect(form.parts.D).toEqual([]);
    expect(form.partD).toBeNull();
    expect(form.issues.map(found => found.ruleId).some(rule => rule.startsWith('973.partD'))).toBe(
      false,
    );
  });

  it('uses the cell overrides of the profile', () => {
    const form = buildForm973(
      input({
        regimes: [PTE],
        partD: { lines: [RND_LINE] },
        overrides: { 'D.r21.israelNonQualifying': 1000 },
      }),
    );
    expect(form.partD?.nexusRatio).toBeCloseTo(0.65, 10);
  });

  it('ignores an invalid override of a Part D cell', () => {
    const form = buildForm973(
      input({
        regimes: [PTE],
        partD: { lines: [RND_LINE] },
        overrides: { 'D.r20.israelQualifying': 'lots' },
      }),
    );
    expect(form.issues.map(found => found.ruleId)).toContain('973.override.invalidValue');
    expect(form.partD?.totalRd).toBe(1000);
  });

  it('refuses an override of a Part D total column: it is the sum of its cells', () => {
    const form = buildForm973(
      input({ regimes: [PTE], partD: { lines: [RND_LINE] }, overrides: { 'D.r26.totalQualifying': 5 } }),
    );
    const found = form.issues.find(issue => issue.ruleId === '973.override.invalidValue');
    expect(found?.path).toBe('D.r26.totalQualifying');
    expect(form.partD?.totalRd).toBe(1000);
  });

  it.each([-1, 100.5, 300])('refuses a nexus ratio override of %s: it is a percentage from 0 to 100', value => {
    const form = buildForm973(
      input({ regimes: [PTE], partD: { lines: [RND_LINE] }, overrides: { 'D.r27.total': value } }),
    );
    expect(form.issues.map(found => found.ruleId)).toContain('973.override.invalidValue');
    expect(form.partD?.nexusRatio).toBe(1);
  });

  it('accepts a nexus ratio override from 0 to 100', () => {
    const form = buildForm973(
      input({ regimes: [PTE], partD: { lines: [RND_LINE] }, overrides: { 'D.r27.total': 0 } }),
    );
    expect(form.partD?.nexusRatio).toBe(0);
  });
});
