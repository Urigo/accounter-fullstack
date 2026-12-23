import { describe, expect, it } from 'vitest';
import {
  buildDeclaration,
  CHECKBOX_CHECKED,
  CHECKBOX_UNCHECKED,
  checkOverrides,
  DECLARATION_CELLS,
  FORM_LAYOUT_2021_10,
  PART_A_CELLS,
  PART_F_COLUMNS,
  type Form973CellOverrides,
} from '../index.js';

const check = (overrides: Form973CellOverrides) =>
  checkOverrides(FORM_LAYOUT_2021_10.cells, overrides);

describe('checkOverrides', () => {
  it('accepts a fitting override of every kind', () => {
    const result = check({
      'A.companyName': 'שם אחר', // text
      'A.incorporationDate': '2020-01-31', // date
      'A.f4.year': 2019, // number
      'E.r31.changeRate': 12.5, // percent
      'F.r36.c16': -5, // number, negative
      [PART_A_CELLS.regulation10]: 'לא', // choice
      [PART_A_CELLS.areaA]: CHECKBOX_CHECKED, // checkbox
    });
    expect(result.issues).toEqual([]);
    expect(Object.keys(result.valid)).toHaveLength(7);
  });

  it('reports an unknown cell and drops it', () => {
    const result = check({ 'A.noSuchCell': 1, 'F.r39.c5': 1 });
    expect(result.issues.map(found => [found.ruleId, found.path])).toEqual([
      ['973.override.unknownCell', 'A.noSuchCell'],
      ['973.override.unknownCell', 'F.r39.c5'],
    ]);
    expect(result.valid).toEqual({});
  });

  it.each([
    ['E.r31.baseline', 'מעל 75'],
    ['E.r31.changeRate', '12.5'],
    ['F.r36.c16', ''],
    ['F.total.corp', Number.NaN],
    ['A.f4.year', Number.POSITIVE_INFINITY],
  ])('rejects the text or non-finite value %j on the numeric cell %s', (id, value) => {
    const result = check({ [id as string]: value as string | number });
    expect(result.issues.map(found => found.ruleId)).toEqual(['973.override.invalidValue']);
    expect(result.issues[0]?.severity).toBe('WARNING');
    expect(result.valid).toEqual({});
  });

  it.each(PART_F_COLUMNS)('rejects an override of the computed total F.total.%s', column => {
    const id = `F.total.${column}`;
    const result = check({ [id]: 1000 });
    expect(result.issues.map(found => [found.ruleId, found.path])).toEqual([
      ['973.override.invalidValue', id],
    ]);
    expect(result.issues[0]?.message).toContain('computed');
    expect(result.valid).toEqual({});
  });

  it('rejects a choice that is not one of the options', () => {
    const regulation10 = PART_A_CELLS.regulation10;
    expect(check({ [regulation10]: 'אולי' }).issues.map(found => found.ruleId)).toEqual([
      '973.override.invalidValue',
    ]);
    expect(check({ [regulation10]: 1 }).issues).toHaveLength(1);
    // The approval has a third option.
    expect(check({ [PART_A_CELLS.approvalStatus]: 'הוגשה בקשה' }).issues).toEqual([]);
    expect(check({ [PART_A_CELLS.vcStatus]: 'הוגשה בקשה' }).issues).toHaveLength(1);
  });

  it('takes ☑ and ☐ on a checkbox, and normalises boolean-ish text', () => {
    const result = check({
      [PART_A_CELLS.areaA]: 'true',
      [PART_A_CELLS.otherArea]: ' False ',
      [PART_A_CELLS.competitiveDirect]: CHECKBOX_UNCHECKED,
    });
    expect(result.issues).toEqual([]);
    expect(result.valid).toEqual({
      [PART_A_CELLS.areaA]: CHECKBOX_CHECKED,
      [PART_A_CELLS.otherArea]: CHECKBOX_UNCHECKED,
      [PART_A_CELLS.competitiveDirect]: CHECKBOX_UNCHECKED,
    });
  });

  it.each(['yes', 'כן', '1', '', 1, 0])('rejects %j on a checkbox', value => {
    const result = check({ [PART_A_CELLS.areaA]: value });
    expect(result.issues.map(found => found.ruleId)).toEqual(['973.override.invalidValue']);
    expect(result.valid).toEqual({});
  });

  it('takes a date as ISO text only, and returns it as the form prints it', () => {
    const result = check({
      [PART_A_CELLS.incorporationDate]: '2020-01-31',
      [DECLARATION_CELLS.date]: '2025-12-01',
    });
    expect(result.issues).toEqual([]);
    expect(result.valid).toEqual({
      [PART_A_CELLS.incorporationDate]: '31/01/2020',
      [DECLARATION_CELLS.date]: '01/12/2025',
    });
  });

  it.each(['31/01/2020', '2020-1-31', '2020-02-30', '2020-13-01', 'היום', '', 20_200_131])(
    'rejects %j on a date cell',
    value => {
      const result = check({ [DECLARATION_CELLS.date]: value });
      expect(result.issues.map(found => found.ruleId)).toEqual(['973.override.invalidValue']);
      expect(result.valid).toEqual({});
    },
  );

  it('does not let the title year be overridden', () => {
    for (const value of [2023, '2023', 'x']) {
      const result = check({ [PART_A_CELLS.taxYear]: value });
      expect(result.issues.map(found => [found.ruleId, found.path])).toEqual([
        ['973.override.invalidValue', PART_A_CELLS.taxYear],
      ]);
      expect(result.valid).toEqual({});
    }
  });

  it('keeps the good overrides next to the bad ones', () => {
    const result = check({ 'A.address': 'כתובת', 'E.r31.baseline': 'x', 'A.nope': 1 });
    expect(result.valid).toEqual({ 'A.address': 'כתובת' });
    expect(result.issues).toHaveLength(2);
  });
});

describe('buildDeclaration', () => {
  it('fills date, name and role from the profile, as INPUT cells', () => {
    expect(
      buildDeclaration({
        signerName: ' דנה דוגמה ',
        signerRole: 'מנהלת כספים',
        signedOn: '2026-07-15',
      }),
    ).toEqual([
      { id: DECLARATION_CELLS.date, value: '15/07/2026', source: 'INPUT', computedValue: null },
      { id: DECLARATION_CELLS.name, value: 'דנה דוגמה', source: 'INPUT', computedValue: null },
      { id: DECLARATION_CELLS.role, value: 'מנהלת כספים', source: 'INPUT', computedValue: null },
    ]);
  });

  it('leaves blank answers empty, and has no signature or stamp cell', () => {
    const cells = buildDeclaration({ signerName: '  ', signerRole: null, signedOn: null });
    expect(cells.map(found => found.value)).toEqual([null, null, null]);
    expect(cells.map(found => found.id)).not.toContain(DECLARATION_CELLS.signature);
    expect(cells.map(found => found.id)).not.toContain(DECLARATION_CELLS.stamp);
  });
});
