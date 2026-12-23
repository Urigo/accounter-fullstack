import { describe, expect, it } from 'vitest';
import {
  buildPartA,
  CHECKBOX_CHECKED,
  CHECKBOX_UNCHECKED,
  PART_A_CELLS,
  type Form973Cell,
  type PartAInput,
} from '../index.js';
import { partAInput, PFE, PTE, SPFE, SPTE } from './fixtures.js';

function build(overrides: Partial<PartAInput> = {}) {
  const result = buildPartA(partAInput(overrides));
  const cell = (id: string): Form973Cell => {
    const found = result.cells.find(candidate => candidate.id === id);
    if (!found) {
      throw new Error(`No cell ${id}`);
    }
    return found;
  };
  const ruleIds = result.issues.map(found => found.ruleId);
  return { ...result, cell, ruleIds };
}

describe('Part A identity', () => {
  it('fills the five identity cells and formats the incorporation date as the form prints it', () => {
    const { cell, issues } = build();
    expect(cell(PART_A_CELLS.companyName).value).toBe('חברת דוגמה בע״מ');
    expect(cell(PART_A_CELLS.fileNumber).value).toBe('123456789');
    expect(cell(PART_A_CELLS.address).value).toBe('רחוב הדוגמה 1, עיר הדוגמה');
    expect(cell(PART_A_CELLS.assessingOffice).value).toBe('משרד שומה לדוגמה');
    expect(cell(PART_A_CELLS.incorporationDate).value).toBe('01/03/2015');
    expect(cell(PART_A_CELLS.companyName).source).toBe('COMPUTED');
    expect(issues).toEqual([]);
  });

  it('leaves blank identity cells empty and names each in an issue path', () => {
    const { cell, issues } = build({
      identity: {
        companyName: null,
        fileNumber: '',
        address: '   ',
        assessingOffice: 'משרד',
        incorporationDate: null,
      },
    });
    expect(cell(PART_A_CELLS.companyName).value).toBeNull();
    expect(cell(PART_A_CELLS.address).value).toBeNull();
    expect(issues.filter(found => found.ruleId === '973.partA.identityMissing')).toHaveLength(4);
    expect(issues.map(found => found.path)).toContain(PART_A_CELLS.incorporationDate);
  });

  it('judges the final identity values: an override fills a blank or empties a filled cell', () => {
    const blank = { ...partAInput().identity, companyName: null };
    const filled = build({
      identity: blank,
      overrides: { [PART_A_CELLS.companyName]: 'חברה אחרת' },
    });
    expect(filled.ruleIds).toEqual([]);
    const emptied = build({ overrides: { [PART_A_CELLS.address]: '' } });
    expect(emptied.issues).toMatchObject([
      { ruleId: '973.partA.identityMissing', path: PART_A_CELLS.address },
    ]);
    const badFile = build({ overrides: { [PART_A_CELLS.fileNumber]: '12' } });
    expect(badFile.ruleIds).toEqual(['973.partA.fileNumberFormat']);
  });

  it.each([
    ['12345678', true],
    ['1234567890', true],
    ['12345678a', true],
    ['123456789', false],
    [' 123456789 ', false],
  ])('file number %j is a format issue: %s', (fileNumber, flagged) => {
    const { ruleIds } = build({
      identity: { ...partAInput().identity, fileNumber },
    });
    expect(ruleIds.includes('973.partA.fileNumberFormat')).toBe(flagged);
  });
});

describe('Part A field 2 (place of activity)', () => {
  it.each([
    ['AREA_A', CHECKBOX_CHECKED, CHECKBOX_UNCHECKED],
    ['OTHER', CHECKBOX_UNCHECKED, CHECKBOX_CHECKED],
    ['DISTRIBUTED', CHECKBOX_CHECKED, CHECKBOX_CHECKED],
  ] as const)('%s ticks area A %s and other %s', (area, areaA, other) => {
    const { cell } = build({ area: { area, areaAShare: area === 'DISTRIBUTED' ? 50 : null } });
    expect(cell(PART_A_CELLS.areaA).value).toBe(areaA);
    expect(cell(PART_A_CELLS.otherArea).value).toBe(other);
  });

  it('ticks neither box and warns when no area is stated', () => {
    const { cell, ruleIds } = build({ area: { area: null } });
    expect(cell(PART_A_CELLS.areaA).value).toBe(CHECKBOX_UNCHECKED);
    expect(cell(PART_A_CELLS.otherArea).value).toBe(CHECKBOX_UNCHECKED);
    expect(ruleIds).toContain('973.partA.areaUnanswered');
  });

  it.each([
    [-0.2, true],
    [-1, true],
    [100.5, true],
    [1000, true],
    [Number.NaN, true],
    [Number.POSITIVE_INFINITY, true],
    [0, false],
    [0.5, false],
    [35, false],
    [99.99, false],
    [100, false],
  ])('the Area A share %s is invalid (not a percent from 0 to 100): %s', (areaAShare, invalid) => {
    const { ruleIds } = build({ area: { area: 'DISTRIBUTED', areaAShare } });
    expect(ruleIds.includes('973.partA.distributedShareInvalid')).toBe(invalid);
  });

  it.each([
    [0, true],
    [100, true],
    [0.01, false],
    [50, false],
    [99.99, false],
    [-5, false],
    [101, false],
  ])('the Area A share %s is degenerate (a warning, not an error): %s', (areaAShare, degenerate) => {
    const { issues } = build({ area: { area: 'DISTRIBUTED', areaAShare } });
    const found = issues.filter(issue => issue.ruleId === '973.partA.distributedShareDegenerate');
    expect(found.length > 0).toBe(degenerate);
    for (const hit of found) {
      expect(hit.severity).toBe('WARNING');
    }
  });

  it('does not judge the share of an enterprise that is not distributed, or a missing one', () => {
    for (const area of ['AREA_A', 'OTHER'] as const) {
      expect(build({ area: { area, areaAShare: 7 } }).ruleIds).toEqual([]);
      expect(build({ area: { area, areaAShare: 1000 } }).ruleIds).toEqual([]);
    }
    expect(build({ area: { area: 'DISTRIBUTED', areaAShare: null } }).ruleIds).toEqual([]);
  });
});

describe('Part A field 3 (approval)', () => {
  it.each([
    ['RECEIVED', 'כן'],
    ['REQUESTED', 'הוגשה בקשה'],
    ['NONE', 'לא'],
    [null, null],
  ] as const)('status %s shows %s', (status, text) => {
    const { cell } = build({ approval: { status, authority: null } });
    expect(cell(PART_A_CELLS.approvalStatus).value).toBe(text);
  });

  it('leaves field 3 blank, with a warning on the cell, when the status is unknown', () => {
    const { cell, issues } = build({ approval: { status: null, authority: 'TAX_AUTHORITY' } });
    expect(cell(PART_A_CELLS.approvalStatus)).toMatchObject({ value: null, source: 'COMPUTED' });
    expect(cell(PART_A_CELLS.approvalAuthority).value).toBeNull();
    expect(issues).toEqual([
      expect.objectContaining({
        ruleId: '973.partA.approvalUnanswered',
        severity: 'WARNING',
        part: 'A',
        path: PART_A_CELLS.approvalStatus,
      }),
    ]);
  });

  it('judges the final value: an override of the cell settles the unanswered warning', () => {
    const { cell, ruleIds } = build({
      approval: { status: null, authority: null },
      overrides: { [PART_A_CELLS.approvalStatus]: 'לא' },
    });
    expect(cell(PART_A_CELLS.approvalStatus)).toMatchObject({ value: 'לא', source: 'OVERRIDE' });
    expect(ruleIds).toEqual([]);
  });

  it('prints the authority of a received approval only, and has no date cell', () => {
    const received = build({
      approval: { status: 'RECEIVED', authority: 'INNOVATION_AUTHORITY' },
    });
    expect(received.cell(PART_A_CELLS.approvalAuthority).value).toBe('הרשות לחדשנות');
    const requested = build({ approval: { status: 'REQUESTED', authority: 'TAX_AUTHORITY' } });
    expect(requested.cell(PART_A_CELLS.approvalAuthority).value).toBeNull();
    expect(received.cells.map(found => found.id)).not.toContain('A.f3.date');
  });

  it('leaves the authority blank, not undefined, for a value outside the enum', () => {
    const { cell, ruleIds } = build({
      approval: { status: 'RECEIVED', authority: 'SOMETHING_ELSE' as never },
    });
    expect(cell(PART_A_CELLS.approvalAuthority).value).toBeNull();
    expect(ruleIds).toEqual(['973.partA.approvalAuthorityMissing']);
  });

  it('warns on a received approval with no authority only', () => {
    expect(build({ approval: { status: 'RECEIVED', authority: null } }).ruleIds).toEqual([
      '973.partA.approvalAuthorityMissing',
    ]);
    for (const status of ['REQUESTED', 'NONE'] as const) {
      expect(build({ approval: { status, authority: null } }).ruleIds).toEqual([]);
    }
  });

  it('judges the final authority: an override that names one settles the warning', () => {
    const { ruleIds, cell } = build({
      approval: { status: 'RECEIVED', authority: null },
      overrides: { [PART_A_CELLS.approvalAuthority]: 'רשות המסים' },
    });
    expect(cell(PART_A_CELLS.approvalAuthority)).toMatchObject({
      value: 'רשות המסים',
      source: 'OVERRIDE',
    });
    expect(ruleIds).toEqual([]);
  });

  it.each([
    ['TAX_AUTHORITY', 'רשות המסים'],
    ['INVESTMENT_AUTHORITY', 'הרשות להשקעות'],
    ['INNOVATION_AUTHORITY', 'הרשות לחדשנות'],
    ['MANAGERS_APPROVAL', 'אישור מנהלים'],
  ] as const)('prints the authority %s as %s', (authority, label) => {
    const { cell } = build({ approval: { status: 'RECEIVED', authority } });
    expect(cell(PART_A_CELLS.approvalAuthority).value).toBe(label);
  });
});

describe('Part A title', () => {
  it('shows the tax year, computed', () => {
    expect(build({ taxYear: 2023 }).cell(PART_A_CELLS.taxYear)).toEqual({
      id: 'A.taxYear',
      value: 2023,
      source: 'COMPUTED',
      computedValue: 2023,
    });
  });
});

describe('Part A field 4 (venture capital)', () => {
  it('shows "לא" with no investment year and "כן" with the year otherwise', () => {
    const none = build();
    expect(none.cell(PART_A_CELLS.vcStatus).value).toBe('לא');
    expect(none.cell(PART_A_CELLS.vcYear).value).toBeNull();
    const some = build({ vcInvestmentYear: 2019 });
    expect(some.cell(PART_A_CELLS.vcStatus).value).toBe('כן');
    expect(some.cell(PART_A_CELLS.vcYear).value).toBe(2019);
  });
});

describe('Part A field 5 (competitive enterprise)', () => {
  const competitive = (
    direct901a: boolean | null,
    directOverride: boolean | null,
    indirect: boolean | null,
  ) => ({ direct901a, directOverride, indirect });

  it('takes "ישיר" from the 901א result (computed) and "עקיף" from the profile (input)', () => {
    const { cell, ruleIds } = build({ competitive: competitive(true, null, false) });
    expect(cell(PART_A_CELLS.competitiveDirect)).toMatchObject({
      value: CHECKBOX_CHECKED,
      source: 'COMPUTED',
    });
    expect(cell(PART_A_CELLS.competitiveIndirect)).toMatchObject({
      value: CHECKBOX_UNCHECKED,
      source: 'INPUT',
      computedValue: null,
    });
    expect(ruleIds).toEqual([]);
  });

  it('lets directOverride win over the 901א result, as an INPUT cell', () => {
    const forced = build({ competitive: competitive(false, true, null) });
    expect(forced.cell(PART_A_CELLS.competitiveDirect)).toMatchObject({
      value: CHECKBOX_CHECKED,
      source: 'INPUT',
    });
    expect(forced.ruleIds).toEqual([]);
    const denied = build({ competitive: competitive(true, false, true) });
    expect(denied.cell(PART_A_CELLS.competitiveDirect)).toMatchObject({
      value: CHECKBOX_UNCHECKED,
      source: 'INPUT',
    });
    expect(denied.cell(PART_A_CELLS.competitiveIndirect).value).toBe(CHECKBOX_CHECKED);
    expect(denied.ruleIds).toEqual([]);
  });

  it('warns when both "ישיר" and "עקיף" are true', () => {
    expect(build({ competitive: competitive(true, null, true) }).ruleIds).toEqual([
      '973.partA.competitiveBothTicked',
    ]);
    expect(build({ competitive: competitive(false, true, true) }).ruleIds).toContain(
      '973.partA.competitiveBothTicked',
    );
    expect(build({ regimes: [PTE], competitive: competitive(true, null, true) }).ruleIds).toContain(
      '973.partA.competitiveBothTicked',
    );
  });

  it('warns on a preferred enterprise that is neither direct nor indirect', () => {
    for (const regimes of [[PFE], [SPFE]]) {
      for (const indirect of [false, null]) {
        expect(build({ regimes, competitive: competitive(false, null, indirect) }).ruleIds).toEqual(
          ['973.partA.competitiveNotMet'],
        );
        // The override of a passing 901א result counts as the direct answer.
        expect(build({ regimes, competitive: competitive(true, false, indirect) }).ruleIds).toEqual(
          ['973.partA.competitiveNotMet'],
        );
      }
      expect(build({ regimes, competitive: competitive(false, null, true) }).ruleIds).toEqual([]);
    }
  });

  it('does not judge competitiveness of a technological enterprise', () => {
    const ruleIds = build({ regimes: [PTE], competitive: competitive(false, null, null) }).ruleIds;
    expect(ruleIds).not.toContain('973.partA.competitiveNotMet');
    expect(
      build({ regimes: [SPTE], competitive: competitive(null, null, null) }).ruleIds,
    ).not.toContain('973.partA.competitiveUnanswered');
  });

  it('warns on an undetermined result of a preferred enterprise unless "עקיף" answers it', () => {
    const undetermined = competitive(null, null, null);
    expect(build({ competitive: undetermined }).ruleIds).toEqual([
      '973.partA.competitiveUnanswered',
    ]);
    expect(build({ competitive: competitive(null, null, true) }).ruleIds).toEqual([]);
    expect(build({ regimes: [SPFE], competitive: undetermined }).ruleIds).toContain(
      '973.partA.competitiveUnanswered',
    );
    // The profile's override settles an undetermined result.
    expect(build({ competitive: competitive(null, true, null) }).ruleIds).toEqual([]);
  });
});

describe('Part A field 6 (special technological enterprise)', () => {
  it('shows "כן" and the group revenue for an SPTE', () => {
    const { cell, issues } = build({ regimes: [SPTE], groupRevenueBillions: 12.5 });
    expect(cell(PART_A_CELLS.spteStatus).value).toBe('כן');
    expect(cell(PART_A_CELLS.groupRevenue)).toMatchObject({ value: 12.5, source: 'INPUT' });
    expect(issues).toEqual([]);
  });

  it('shows "לא" and no revenue for any other regime', () => {
    for (const regimes of [[PFE], [SPFE], [PTE]]) {
      const { cell } = build({ regimes, groupRevenueBillions: 3 });
      expect(cell(PART_A_CELLS.spteStatus).value).toBe('לא');
      expect(cell(PART_A_CELLS.groupRevenue).value).toBeNull();
    }
  });

  it('accepts a group revenue of exactly 10 billion and rejects anything below', () => {
    expect(build({ regimes: [SPTE], groupRevenueBillions: 10 }).ruleIds).toEqual([]);
    expect(build({ regimes: [SPTE], groupRevenueBillions: 9.99 }).ruleIds).toEqual([
      '973.partA.spteGroupRevenueThreshold',
    ]);
  });

  it('asks for the revenue of an SPTE', () => {
    expect(build({ regimes: [SPTE], groupRevenueBillions: null }).ruleIds).toEqual([
      '973.partA.spteGroupRevenueMissing',
    ]);
  });

  it('flags a group at or above 10 billion that holds only a non-special technological regime', () => {
    expect(build({ regimes: [PTE], groupRevenueBillions: 10 }).ruleIds).toEqual([
      '973.partA.spteGroupRevenueThreshold',
    ]);
    expect(build({ regimes: [PTE], groupRevenueBillions: 9.9 }).ruleIds).toEqual([]);
    // A preferred (non-technological) enterprise has no field 6 to contradict.
    expect(build({ regimes: [PFE], groupRevenueBillions: 20 }).ruleIds).toEqual([]);
  });
});

describe('Part A field 7 (regulation 10)', () => {
  it.each([2017, 2020, 2021])('is the profile answer for %s', year => {
    expect(
      build({ taxYear: year, regulation10Applied: true }).cell(PART_A_CELLS.regulation10),
    ).toMatchObject({ value: 'כן', source: 'INPUT' });
    expect(
      build({ taxYear: year, regulation10Applied: false }).cell(PART_A_CELLS.regulation10),
    ).toMatchObject({ value: 'לא', source: 'INPUT' });
  });

  it('warns when a year up to 2021 has no answer', () => {
    const { cell, ruleIds } = build({ taxYear: 2021, regulation10Applied: null });
    expect(cell(PART_A_CELLS.regulation10).value).toBeNull();
    expect(ruleIds).toEqual(['973.partA.regulation10Unanswered']);
  });

  it.each([2022, 2023, 2025, 2030])('is "לא", computed, for %s whatever the input says', year => {
    for (const regulation10Applied of [false, null]) {
      const { cell, issues } = build({ taxYear: year, regulation10Applied });
      expect(cell(PART_A_CELLS.regulation10)).toMatchObject({ value: 'לא', source: 'COMPUTED' });
      expect(issues).toEqual([]);
    }
  });

  it('reports the error once when both the profile answer and an override say "כן"', () => {
    const { ruleIds } = build({
      taxYear: 2023,
      regulation10Applied: true,
      overrides: { [PART_A_CELLS.regulation10]: 'כן' },
    });
    expect(ruleIds).toEqual(['973.partA.regulation10AfterTransition']);
  });

  it('ignores an "applied" answer after 2021 and raises an error', () => {
    const { cell, issues } = build({ taxYear: 2022, regulation10Applied: true });
    expect(cell(PART_A_CELLS.regulation10).value).toBe('לא');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      ruleId: '973.partA.regulation10AfterTransition',
      severity: 'ERROR',
      path: PART_A_CELLS.regulation10,
    });
  });

  it('raises the error when an override puts "כן" in field 7 after 2021, but not before', () => {
    const after = build({
      taxYear: 2023,
      overrides: { [PART_A_CELLS.regulation10]: 'כן' },
    });
    expect(after.cell(PART_A_CELLS.regulation10)).toMatchObject({
      value: 'כן',
      source: 'OVERRIDE',
      computedValue: 'לא',
    });
    expect(after.ruleIds).toEqual(['973.partA.regulation10AfterTransition']);
    const before = build({
      taxYear: 2021,
      regulation10Applied: false,
      overrides: { [PART_A_CELLS.regulation10]: 'כן' },
    });
    expect(before.ruleIds).toEqual([]);
  });
});

describe('Part A overrides', () => {
  it('replace the value, keep what was computed, and mark the source', () => {
    const { cell } = build({ overrides: { [PART_A_CELLS.address]: 'כתובת אחרת' } });
    expect(cell(PART_A_CELLS.address)).toEqual({
      id: PART_A_CELLS.address,
      value: 'כתובת אחרת',
      source: 'OVERRIDE',
      computedValue: 'רחוב הדוגמה 1, עיר הדוגמה',
    });
  });

  it('ignore ids that are not Part A cells', () => {
    const { cells } = build({ overrides: { 'E.r31.baseline': 5 } });
    expect(cells.every(found => found.source !== 'OVERRIDE')).toBe(true);
  });
});
