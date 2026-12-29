import { describe, expect, it } from 'vitest';
import {
  asOfYearEnd,
  boldRuns,
  columnHeadings,
  countFailedChecks,
  cssString,
  figureText,
  hebrewLongDate,
  isBoldLine,
  isFigureCell,
  keepAbbreviationStops,
  leadsIntoNext,
  noteHeading,
  notEndedUntil,
  referencedFootnotes,
  rowBreakClasses,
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

describe('bold text', () => {
  it('makes what is between two pairs of asterisks bold, a whole line or part of one', () => {
    expect(boldRuns('**1. כללי**')).toEqual([{ text: '1. כללי', bold: true }]);
    expect(boldRuns('שיעור של **15%** לשנה')).toEqual([
      { text: 'שיעור של ', bold: false },
      { text: '15%', bold: true },
      { text: ' לשנה', bold: false },
    ]);
    expect(boldRuns('**א** ו-**ב**').map(run => run.bold)).toEqual([true, false, true]);
  });

  it('reads each line on its own, and leaves plain text as one run', () => {
    expect(boldRuns('**2. בסיס הדיווח**\nהדוחות ערוכים לפי העלות.')).toEqual([
      { text: '2. בסיס הדיווח', bold: true },
      { text: '\nהדוחות ערוכים לפי העלות.', bold: false },
    ]);
    expect(boldRuns('טקסט רגיל')).toEqual([{ text: 'טקסט רגיל', bold: false }]);
    expect(boldRuns('')).toEqual([]);
  });

  it('keeps marks that do not close, or that hold nothing, as they were written', () => {
    for (const text of ['**לא נסגר', 'מכפלה 2 ** 3', '****', '** רווח בהתחלה**', '**שורה\nאחרת**']) {
      expect(boldRuns(text), text).toEqual([{ text, bold: false }]);
    }
  });

  it('takes markup for text: nothing but the asterisks is read', () => {
    expect(boldRuns('**<b>x</b>** <script>alert(1)</script>')).toEqual([
      { text: '<b>x</b>', bold: true },
      { text: ' <script>alert(1)</script>', bold: false },
    ]);
  });

  it('knows a line that is all bold: a sub-heading', () => {
    expect(isBoldLine('**1. כללי**')).toBe(true);
    expect(isBoldLine('  **1. כללי** ')).toBe(true);
    expect(isBoldLine('**1. כללי**:')).toBe(true);
    expect(isBoldLine('**1.** כללי')).toBe(false);
    expect(isBoldLine('כללי')).toBe(false);
    expect(isBoldLine(':')).toBe(false);
  });

  it('knows a paragraph that leads into the next: a sub-heading, or a line ending in a colon', () => {
    expect(leadsIntoNext('**1. כללי**')).toBe(true);
    expect(leadsIntoNext('הרכב הרכוש הקבוע: ')).toBe(true);
    expect(leadsIntoNext('המטבע: שקל חדש.')).toBe(false);
  });
});

describe('keepAbbreviationStops', () => {
  it('keeps the full stop of a Latin abbreviation after it in a right-to-left line', () => {
    expect(keepAbbreviationStops('הסכם עם Example Ltd. בסך 100')).toBe(
      'הסכם עם Example Ltd.\u200E בסך 100',
    );
    expect(keepAbbreviationStops('Example Inc.')).toBe('Example Inc.\u200E');
    // once is enough
    expect(keepAbbreviationStops(keepAbbreviationStops('Example Ltd.'))).toBe(
      'Example Ltd.\u200E',
    );
  });

  it('leaves the full stop that ends a sentence, and words that only start like one', () => {
    for (const text of ['המערכת נקראת Orbit Ledger. היא נמכרת', 'Income. הכנסות', 'סה"כ 15%.']) {
      expect(keepAbbreviationStops(text), text).toBe(text);
    }
  });
});

describe('cssString', () => {
  it('keeps letters, digits and spaces, and escapes everything else', () => {
    expect(cssString('אקמה תוכנה 2')).toBe('"אקמה תוכנה 2"');
    expect(cssString('אקמה בע"מ')).toBe('"אקמה בע\\22 מ"');
    // nothing typed can end the string or the rule
    expect(cssString('a"; } body { display: none').slice(1, -1)).not.toMatch(/[";{}:]/);
    expect(cssString('a\\b\nc')).toBe('"a\\5c b\\a c"');
  });
});

describe('rowBreakClasses', () => {
  it('never splits a row, and keeps the first two rows and the last two together', () => {
    expect(rowBreakClasses(0, 5)).toBe('break-inside-avoid break-after-avoid');
    expect(rowBreakClasses(2, 5)).toBe('break-inside-avoid');
    expect(rowBreakClasses(4, 5)).toBe('break-inside-avoid break-before-avoid');
    // a table of one row has nothing to stay with
    expect(rowBreakClasses(0, 1)).toBe('break-inside-avoid break-after-avoid');
  });

  it('keeps a caption with the row under it, and a sum with the row above it', () => {
    expect(rowBreakClasses(3, 9, 'HEADING')).toContain('break-after-avoid');
    expect(rowBreakClasses(3, 9, 'SUBTOTAL')).toContain('break-before-avoid');
    expect(rowBreakClasses(3, 9, 'TOTAL')).toContain('break-before-avoid');
    expect(rowBreakClasses(3, 9, 'ITEM')).toBe('break-inside-avoid');
  });
});

describe('statementsFileName', () => {
  it('names the PDF after the year', () => {
    expect(statementsFileName(2025)).toBe('financial-statements-2025');
  });
});

describe('isFigureCell', () => {
  it('takes digits with their signs, separators and brackets for a figure', () => {
    for (const text of ['-500', '\u2212500', '(1,200)', '15%', '6%-7%', '1,234.50', '01/01/2025-31/12/2025', '₪ 300', '+12']) {
      expect(isFigureCell(text), text).toBe(true);
    }
  });

  it('leaves words, and text with no digit, as they are', () => {
    for (const text of ['', '-', '%', 'מחשבים', 'ריהוט (Furniture)', 'פריט 3', 'IFRS 15', '3 שנים']) {
      expect(isFigureCell(text), text).toBe(false);
    }
  });
});

describe('notEndedUntil', () => {
  it('is the period end until that day has passed, by the day in Israel', () => {
    expect(notEndedUntil('2026-12-31', new Date('2026-06-01T10:00:00Z'))).toBe('2026-12-31');
    // the last day itself has not passed
    expect(notEndedUntil('2026-12-31', new Date('2026-12-31T12:00:00Z'))).toBe('2026-12-31');
    // 22:30 UTC on the 31st is already the 1st in Israel
    expect(notEndedUntil('2026-12-31', new Date('2026-12-31T22:30:00Z'))).toBeNull();
    expect(notEndedUntil('2025-12-31', new Date('2026-06-01T10:00:00Z'))).toBeNull();
    expect(notEndedUntil(null)).toBeNull();
  });
});
