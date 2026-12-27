import { describe, expect, it } from 'vitest';
import {
  asOfYearEnd,
  columnHeadings,
  countFailedChecks,
  figureText,
  hebrewLongDate,
  noteHeading,
  referencedFootnotes,
  rowClasses,
  sortChecks,
  statementsFileName,
  yearEndCaption,
} from '../document-format.js';

describe('hebrewLongDate', () => {
  it('writes a date out in Hebrew', () => {
    expect(hebrewLongDate('2026-03-15')).toBe('15 במרץ 2026');
    expect(hebrewLongDate('2025-12-31')).toBe('31 בדצמבר 2025');
    expect(hebrewLongDate('2026-01-01')).toBe('1 בינואר 2026');
  });

  it('has nothing to say for no date, or for something that is not a day', () => {
    expect(hebrewLongDate(null)).toBeNull();
    expect(hebrewLongDate(undefined)).toBeNull();
    expect(hebrewLongDate('')).toBeNull();
    expect(hebrewLongDate('soon')).toBeNull();
    expect(hebrewLongDate('2026-13-01')).toBeNull();
    expect(hebrewLongDate('2026-02-00')).toBeNull();
  });
});

describe('column headings', () => {
  it('names the year end', () => {
    expect(yearEndCaption(2025)).toBe('31 בדצמבר 2025');
    expect(asOfYearEnd(2025)).toBe('ליום 31 בדצמבר 2025');
  });

  it('heads the balance sheet with the two dates', () => {
    expect(columnHeadings('balanceSheet', 2025, true)).toEqual({
      over: null,
      columns: ['31 בדצמבר 2025', '31 בדצמבר 2024'],
    });
  });

  it('heads the profit and loss with the years, under the year that ended', () => {
    expect(columnHeadings('profitAndLoss', 2025, true)).toEqual({
      over: 'לשנה שהסתיימה ביום 31 בדצמבר',
      columns: ['2025', '2024'],
    });
  });

  it('heads a breakdown with the bare years', () => {
    expect(columnHeadings('plain', 2025, true)).toEqual({ over: null, columns: ['2025', '2024'] });
  });

  it('leaves the prior year out when it does not print', () => {
    expect(columnHeadings('balanceSheet', 2025, false).columns).toEqual(['31 בדצמבר 2025']);
    expect(columnHeadings('profitAndLoss', 2025, false).columns).toEqual(['2025']);
    expect(columnHeadings('plain', 2025, false).columns).toEqual(['2025']);
  });
});

describe('rowClasses', () => {
  it('makes a heading bold, with no rule', () => {
    const heading = rowClasses('HEADING');
    expect(heading.row).toContain('font-bold');
    expect(heading.figure).toBe('');
  });

  it('leaves an item and a note row plain', () => {
    for (const kind of ['ITEM', 'NOTE_ROW', 'SOMETHING_NEW']) {
      expect(rowClasses(kind)).toEqual({ row: '', label: '', figure: '' });
    }
  });

  it('draws one rule over a subtotal', () => {
    const subtotal = rowClasses('SUBTOTAL');
    expect(subtotal.row).not.toContain('font-bold');
    expect(subtotal.figure).toContain('border-t');
    expect(subtotal.figure).not.toContain('border-double');
  });

  it('makes a total bold over a double rule', () => {
    const total = rowClasses('TOTAL');
    expect(total.row).toContain('font-bold');
    expect(total.figure).toContain('border-t');
    expect(total.figure).toContain('border-double');
  });
});

describe('figureText', () => {
  it('prints the text as it came, and nothing for no figure', () => {
    expect(figureText({ text: '(1,234)' })).toBe('(1,234)');
    expect(figureText({ text: '-' })).toBe('-');
    expect(figureText(null)).toBe('');
    expect(figureText(undefined)).toBe('');
  });
});

describe('noteHeading', () => {
  it('joins the caption, the number and the title', () => {
    expect(noteHeading('ביאור', 3, 'כללי')).toBe('ביאור 3 - כללי');
  });
});

describe('referencedFootnotes', () => {
  const footnotes = [
    { marker: '*', text: 'first' },
    { marker: '**', text: 'second' },
    { marker: '***', text: 'third' },
  ];

  it('keeps the footnotes the rows refer to, in the order of the document, each once', () => {
    const rows = [{ footnote: '***' }, { footnote: null }, { footnote: '*' }, { footnote: '***' }];
    expect(referencedFootnotes(rows, footnotes).map(footnote => footnote.marker)).toEqual([
      '*',
      '***',
    ]);
  });

  it('is empty when no row has a footnote', () => {
    expect(referencedFootnotes([{ footnote: null }, { footnote: undefined }], footnotes)).toEqual(
      [],
    );
  });
});

describe('checks', () => {
  const checks = [
    { key: 'a', status: 'PASS' },
    { key: 'b', status: 'FAIL' },
    { key: 'c', status: 'INFO' },
    { key: 'd', status: 'FAIL' },
    { key: 'e', status: 'PASS' },
  ];

  it('puts what failed first, then the information, each in its own order', () => {
    expect(sortChecks(checks).map(check => check.key)).toEqual(['b', 'd', 'c', 'a', 'e']);
    // the list it was given is left as it was
    expect(checks.map(check => check.key)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('counts the checks that fail', () => {
    expect(countFailedChecks(checks)).toBe(2);
    expect(countFailedChecks([])).toBe(0);
    expect(countFailedChecks(null)).toBe(0);
    expect(countFailedChecks(undefined)).toBe(0);
  });
});

describe('statementsFileName', () => {
  it('names the PDF after the year', () => {
    expect(statementsFileName(2025)).toBe('financial-statements-2025');
  });
});
