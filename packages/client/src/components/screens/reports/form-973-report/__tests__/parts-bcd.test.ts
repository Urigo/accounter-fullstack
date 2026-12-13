import { describe, expect, it } from 'vitest';
import {
  ELIGIBILITY_TEST_LABELS,
  eligibilityHeadline,
  formatPartBValue,
  isPartDCellCrossed,
  isPartDTotalCell,
  overrideOriginText,
  partBColumnToken,
  partBOpenCellId,
  type EligibilityView,
  type PartBRowView,
} from '../parts-bcd.js';

describe('partBColumnToken', () => {
  it('turns the server enum into the token of the cell ID', () => {
    expect(partBColumnToken('Y_MINUS_4')).toBe('yMinus4');
    expect(partBColumnToken('Y_MINUS_1')).toBe('yMinus1');
    expect(partBColumnToken('YEAR')).toBe('year');
    expect(partBColumnToken('AVG')).toBe('avg');
  });
});

describe('partBOpenCellId', () => {
  // row 11 of the form: the tax year is crossed out
  const row11: PartBRowView = {
    row: 11,
    label: 'הוצאות מו״פ',
    formColumns: ['yMinus4', 'yMinus3', 'yMinus2', 'yMinus1', 'avg'],
    cellIds: [
      'B.r11.yMinus4',
      'B.r11.yMinus3',
      'B.r11.yMinus2',
      'B.r11.yMinus1',
      'B.r11.avg',
    ],
  };

  it('finds the cell of an open column by the report’s IDs', () => {
    expect(partBOpenCellId(row11, 'yMinus2')).toBe('B.r11.yMinus2');
    expect(partBOpenCellId(row11, 'avg')).toBe('B.r11.avg');
  });

  it('has none where the paper form crosses the cell out', () => {
    expect(partBOpenCellId(row11, 'year')).toBeNull();
  });
});

describe('formatPartBValue', () => {
  it('prints whole shekels for rows 10 and 11', () => {
    expect(formatPartBValue(10, 'NUMBER', 12_345_678.4)).toBe('12,345,678');
    expect(formatPartBValue(11, 'NUMBER', -2_000)).toBe('−2,000');
  });

  it('prints headcounts and percents with one decimal', () => {
    expect(formatPartBValue(13, 'NUMBER', 12.25)).toBe('12.3');
    expect(formatPartBValue(14, 'NUMBER', 3)).toBe('3.0');
    expect(formatPartBValue(12, 'PERCENT', 8.04)).toBe('8.0%');
    expect(formatPartBValue(17, 'PERCENT', 31.26)).toBe('31.3%');
    // the cell's kind decides, not the row
    expect(formatPartBValue(16, 'PERCENT', 5)).toBe('5.0%');
  });
});

describe('Part D grid', () => {
  const cellIds = new Set(['D.r25.israelQualifying', 'D.r25.abroadQualifying', 'D.r25.totalQualifying']);
  const crossed = new Set(['D.r25.israelNonQualifying', 'D.r27.israel']);

  it('crosses the cells the report lists, and the cells it does not have', () => {
    expect(isPartDCellCrossed('D.r25.israelNonQualifying', crossed, cellIds)).toBe(true);
    // not listed, but the report has no such cell either
    expect(isPartDCellCrossed('D.r25.abroadNonQualifying', crossed, cellIds)).toBe(true);
    expect(isPartDCellCrossed('D.r25.israelQualifying', crossed, cellIds)).toBe(false);
  });

  it('knows the total columns of rows 20 to 26, which cannot be overridden', () => {
    expect(isPartDTotalCell('D.r20.totalQualifying')).toBe(true);
    expect(isPartDTotalCell('D.r26.totalNonQualifying')).toBe(true);
    expect(isPartDTotalCell('D.r25.totalQualifying')).toBe(true);
    expect(isPartDTotalCell('D.r22.israelQualifying')).toBe(false);
    // the ratio is one merged cell, and it can be overridden
    expect(isPartDTotalCell('D.r27.total')).toBe(false);
  });
});

describe('overrideOriginText', () => {
  it('says whether an override was saved this year or an earlier one', () => {
    expect(overrideOriginText(2024, 2024)).toBe('set this year');
    expect(overrideOriginText(2022, 2024)).toBe('set in 2022');
    expect(overrideOriginText(null, 2024)).toBe('saved on an unknown year');
  });
});

describe('ELIGIBILITY_TEST_LABELS', () => {
  it('names the tests without their thresholds: the server’s detail carries those', () => {
    for (const label of Object.values(ELIGIBILITY_TEST_LABELS)) {
      expect(label).not.toMatch(/%|מיליון|לפחות|מעל/);
    }
  });
});

describe('eligibilityHeadline', () => {
  const base: EligibilityView = { status: 'ELIGIBLE', eligibleBy: [], tests: [] };

  it('names the tests that made the enterprise eligible', () => {
    const text = eligibilityHeadline({ ...base, eligibleBy: ['RD_RATIO', 'VENTURE_CAPITAL'] });
    expect(text).toContain('שיעור הוצאות המו״פ');
    expect(text).toContain('קרן הון סיכון');
  });

  it('words the other two verdicts', () => {
    expect(eligibilityHeadline({ ...base, status: 'NOT_ELIGIBLE' })).toContain('אף מסלול');
    expect(eligibilityHeadline({ ...base, status: 'UNDETERMINED' })).toContain('חסר נתון');
  });
});
