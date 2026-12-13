import { describe, expect, it } from 'vitest';
import {
  applicableParts,
  FORM_LAYOUT_2021_10,
  FORM_VERSION_BY_TAX_YEAR,
  partECellId,
  partFCellId,
  partFTotalCellId,
  PART_A_CELLS,
  PART_E_COLUMNS,
  PART_E_ROWS,
  PART_F_COLUMNS,
  PART_F_ROWS,
  regimeFamilies,
  regimeFamilyOf,
  resolveFormLayout,
} from '../index.js';
import { PFE, PTE, SPFE, SPTE } from './fixtures.js';

describe('regime families', () => {
  it('maps the four regimes to technology and special flags', () => {
    expect(regimeFamilyOf('PREFERRED_ENTERPRISE')).toMatchObject({
      code: 'PFE',
      technology: false,
      special: false,
    });
    expect(regimeFamilyOf('SPECIAL_PREFERRED_ENTERPRISE')).toMatchObject({
      code: 'SPFE',
      technology: false,
      special: true,
    });
    expect(regimeFamilyOf('PREFERRED_TECHNOLOGY_ENTERPRISE')).toMatchObject({
      code: 'PTE',
      technology: true,
      special: false,
    });
    expect(regimeFamilyOf('SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE')).toMatchObject({
      code: 'SPTE',
      technology: true,
      special: true,
    });
  });

  it('drops the legacy regimes and unknown names', () => {
    expect(regimeFamilyOf('APPROVED_ENTERPRISE')).toBeNull();
    expect(regimeFamilyOf('BENEFITED_ENTERPRISE')).toBeNull();
    expect(regimeFamilyOf('toString')).toBeNull();
    expect(regimeFamilies(['APPROVED_ENTERPRISE'])).toEqual([]);
  });

  it('lists each family once, in PFE, SPFE, PTE, SPTE order', () => {
    expect(
      regimeFamilies([
        'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
        'PREFERRED_ENTERPRISE',
        'PREFERRED_ENTERPRISE',
        'BENEFITED_ENTERPRISE',
      ]).map(family => family.code),
    ).toEqual(['PFE', 'SPTE']);
  });
});

describe('applicableParts', () => {
  it.each([
    ['PFE', [PFE]],
    ['SPFE', [SPFE]],
    ['PFE + SPFE', [PFE, SPFE]],
  ])('%s files A, E, F rows 36 and 38 and the declaration only', (_name, families) => {
    const result = applicableParts(families);
    expect(result.parts).toEqual({
      A: 'AVAILABLE',
      B: 'NOT_APPLICABLE',
      C: 'NOT_APPLICABLE',
      D: 'NOT_APPLICABLE',
      E: 'AVAILABLE',
      F: 'AVAILABLE',
      DECLARATION: 'AVAILABLE',
    });
    expect(result.partFRows).toEqual({
      35: 'NOT_APPLICABLE',
      36: 'AVAILABLE',
      37: 'NOT_APPLICABLE',
      38: 'AVAILABLE',
    });
    expect(result.noRegime).toBe(false);
  });

  it.each([
    ['PTE', [PTE]],
    ['SPTE', [SPTE]],
    ['PFE + PTE', [PFE, PTE]],
  ])('%s files every part; B, C, D and rows 35, 37 are present but not yet computed', (_n, f) => {
    const result = applicableParts(f);
    expect(result.parts).toEqual({
      A: 'AVAILABLE',
      B: 'NOT_YET_COMPUTED',
      C: 'NOT_YET_COMPUTED',
      D: 'NOT_YET_COMPUTED',
      E: 'AVAILABLE',
      F: 'AVAILABLE',
      DECLARATION: 'AVAILABLE',
    });
    expect(result.partFRows).toEqual({
      35: 'NOT_YET_COMPUTED',
      36: 'AVAILABLE',
      37: 'NOT_YET_COMPUTED',
      38: 'AVAILABLE',
    });
  });

  it('falls back to the preferred parts when no regime is active', () => {
    const result = applicableParts([]);
    expect(result.noRegime).toBe(true);
    expect(result.parts.B).toBe('NOT_APPLICABLE');
    expect(result.parts.E).toBe('AVAILABLE');
  });
});

describe('form layout', () => {
  it('has unique cell IDs', () => {
    const ids = FORM_LAYOUT_2021_10.cells.map(cell => cell.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has the Part A fields with the form footnote numbers', () => {
    const byId = new Map(FORM_LAYOUT_2021_10.cells.map(cell => [cell.id, cell]));
    expect(byId.get(PART_A_CELLS.companyName)?.label).toBe('שם החברה/השותפות');
    expect(byId.get(PART_A_CELLS.fileNumber)?.label).toBe('מספר תיק');
    expect(byId.get(PART_A_CELLS.areaA)).toMatchObject({ footnote: 2 });
    expect(byId.get(PART_A_CELLS.otherArea)).toMatchObject({ footnote: 2 });
    expect(byId.get(PART_A_CELLS.approvalStatus)).toMatchObject({
      footnote: 3,
      label: 'התקבל אישור בגין המפעל',
    });
    expect(byId.get(PART_A_CELLS.vcStatus)).toMatchObject({ footnote: 4 });
    expect(byId.get(PART_A_CELLS.competitiveDirect)).toMatchObject({ footnote: 5 });
    expect(byId.get(PART_A_CELLS.competitiveIndirect)).toMatchObject({ footnote: 5 });
    expect(byId.get(PART_A_CELLS.spteStatus)).toMatchObject({ footnote: 6 });
    expect(byId.get(PART_A_CELLS.groupRevenue)).toMatchObject({
      footnote: 6,
      label: 'כן, הכנסות הקבוצה',
      unit: 'NIS_BILLIONS',
    });
    // The title carries the tax year; field 3 has no date cell (the form prints one blank).
    expect(byId.get(PART_A_CELLS.taxYear)).toMatchObject({ label: 'לשנת המס', kind: 'number' });
    expect([...byId.keys()].filter(id => id.startsWith('A.f3.'))).toEqual([
      'A.f3.status',
      'A.f3.authority',
    ]);
    expect(byId.get(PART_A_CELLS.regulation10)).toMatchObject({
      footnote: 7,
      label: 'יישום תקנה 10 (הוראת השעה)',
    });
  });

  it('has Part E rows 31 to 34 by 4 columns and Part F rows 35 to 38 by 7 columns plus totals', () => {
    const ids = new Set(FORM_LAYOUT_2021_10.cells.map(cell => cell.id));
    expect(PART_E_ROWS).toEqual([31, 32, 33, 34]);
    expect(PART_E_COLUMNS).toEqual(['baseline', 'year', 'changeAmount', 'changeRate']);
    for (const row of PART_E_ROWS) {
      for (const column of PART_E_COLUMNS) {
        expect(ids.has(partECellId(row, column))).toBe(true);
      }
    }
    expect(PART_F_ROWS).toEqual([35, 36, 37, 38]);
    expect(PART_F_COLUMNS).toEqual(['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16', 'corp']);
    for (const column of PART_F_COLUMNS) {
      expect(ids.has(partFTotalCellId(column))).toBe(true);
      for (const row of PART_F_ROWS) {
        expect(ids.has(partFCellId(row, column))).toBe(true);
      }
    }
    expect(partFCellId(36, 'c7_5')).toBe('F.r36.c7_5');
    expect(partFTotalCellId('corp')).toBe('F.total.corp');
  });

  it('has the declaration cells', () => {
    const declaration = FORM_LAYOUT_2021_10.cells
      .filter(cell => cell.part === 'DECLARATION')
      .map(cell => cell.label);
    expect(declaration).toEqual(['תאריך', 'שם', 'תפקיד', 'חתימה', 'חותמת']);
  });

  it('maps every supported tax year to a layout that exists', () => {
    for (const [year, version] of Object.entries(FORM_VERSION_BY_TAX_YEAR)) {
      const resolved = resolveFormLayout(Number(year));
      expect(resolved.layout?.version, year).toBe(version);
      expect(resolved.issues).toEqual([]);
    }
  });

  it('reports a year with no version, at both ends and for prototype names', () => {
    for (const year of [2016, 2027, 0, Number.NaN]) {
      const resolved = resolveFormLayout(year);
      expect(resolved.layout).toBeNull();
      expect(resolved.issues.map(found => found.ruleId)).toEqual(['973.version.unknownYear']);
    }
    expect(resolveFormLayout(2017).layout).not.toBeNull();
    expect(resolveFormLayout(2026).layout).not.toBeNull();
  });
});
