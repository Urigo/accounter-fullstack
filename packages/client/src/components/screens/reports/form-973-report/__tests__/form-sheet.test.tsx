import { afterEach, describe, expect, it, vi } from 'vitest';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { Form973EditingContext, type Form973Editing } from '../editing-context.js';
import { Form973Sheet } from '../form-sheet.js';
import type { CellIssue } from '../helpers.js';
import {
  DISTRIBUTED_ROWS,
  F_COLUMNS,
  pfeAreaACells,
  PTE_ROWS,
  sheetData,
  type ReportOptions,
} from './fixtures.js';

vi.mock('relay-runtime', async importOriginal => ({
  ...(await importOriginal<typeof import('relay-runtime')>()),
  readInlineData: (_fragment: unknown, key: unknown) => key,
}));

afterEach(cleanup);

const renderSheet = (
  options: ReportOptions = {},
  editing: Form973Editing | null = null,
  issues?: readonly CellIssue[],
) =>
  render(
    <Form973EditingContext.Provider value={editing}>
      <Form973Sheet data={sheetData(options)} issues={issues} />
    </Form973EditingContext.Provider>,
  );

const cellText = (el: HTMLElement, cellId: string) => byTestId(el, `cell-${cellId}`).textContent;
const crossedCells = (el: HTMLElement, row: number) =>
  F_COLUMNS.filter(
    column => byTestId(el, `cell-F.r${row}.${column}`).getAttribute('data-crossed') === 'true',
  );

describe('Form973Sheet: a preferred enterprise in area A', () => {
  const options: ReportOptions = { cells: pfeAreaACells(), baselineSourceYear: 2024 };

  it('prints two A4 right-to-left pages, the second starting a new printed page', async () => {
    const el = await renderSheet(options);
    const first = byTestId(el, 'form-973-sheet-1');
    const second = byTestId(el, 'form-973-sheet-2');
    expect(first.getAttribute('dir')).toBe('rtl');
    expect(first.getAttribute('lang')).toBe('he');
    expect(second.className).toContain('print:break-before-page');
    expect(first.className).not.toContain('print:break-before-page');
  });

  it('prints the title with the tax year, and the company details', async () => {
    const el = await renderSheet(options);
    const first = byTestId(el, 'form-973-sheet-1').textContent!;
    expect(first).toContain('הודעה שנתית למפעל טכנולוגי / מועדף');
    expect(first).toContain('לשנת המס');
    expect(first).toContain('(להלן ״שנת המס״)');
    expect(byTestId(el, 'value-year').textContent).toBe('2024');
    expect(byTestId(el, 'value-A.companyName').textContent).toBe('חברת בדיקה בע״מ');
    expect(byTestId(el, 'value-A.fileNumber').textContent).toBe('514000000');
    expect(byTestId(el, 'value-A.address').textContent).toBe('הרצל 1, תל אביב');
    expect(byTestId(el, 'value-A.assessingOffice').textContent).toBe('תל אביב 3');
    expect(byTestId(el, 'value-A.incorporationDate').textContent).toBe('01/02/2015');
  });

  it('prints the official texts of the form, verbatim', async () => {
    const el = await renderSheet(options);
    const first = byTestId(el, 'form-973-sheet-1');
    // the form number, large, in the corner
    expect(byTestId(el, 'form-number').textContent).toBe('973');
    expect(byTestId(el, 'form-number').className).toContain('text-4xl');
    // the title with its footnote marker, the year in the blank, the terms note, the footnote
    expect(first.querySelector('h2')!.textContent).toBe('הודעה שנתית למפעל טכנולוגי / מועדף(1)');
    expect(byTestId(el, 'title-marker').textContent).toBe('(1)');
    expect(byTestId(el, 'terms-note').textContent).toBe(
      'לכל מונח בטופס זה תהא המשמעות הנודעת לו בחוק לעידוד השקעות הון, התשי״ט - 1959 (להלן: ״החוק״) ובתקנות לעידוד השקעות הון (הכנסה טכנולוגית מועדפת ורווח הון למפעל טכנולוגי) התשע״ז - 2017 (להלן: ״התקנות״)',
    );
    expect(byTestId(el, 'footnote-1').textContent).toBe(
      '(1) מפעל מועדף שעל הכנסתו המועדפת חלה הגדרת ״הכנסה מועדפת״ כנוסחה לאחר תיקון מס׳ 73 לחוק.',
    );
    // the declaration's paragraph, above the signature row
    expect(byTestId(el, 'declaration-text').textContent).toBe(
      'אני הח״מ, מצהיר/ה בזה כי כל הנתונים בדוח זה על נספחיו, הם נכונים ומלאים וכי החברה עומדת בהגדרת ״חברה מועדפת״ שבסעיף 51 לחוק ובכל התנאים הקבועים בו ובדרישות התיעוד והמעקב הקבועות בתקנה 8 ו/או 5 לתקנות. ידוע לי כי מסירת נתונים שאינם נכונים מהווה עבירה על פי חוק.',
    );
  });

  it('heads the parts with the official names alone, without invented subtitles', async () => {
    const el = await renderSheet(options);
    const headings = [...el.querySelectorAll('h3')].map(heading => heading.textContent);
    expect(headings).toEqual(['חלק א', 'חלק ה', 'חלק ו', 'הצהרה']);
    expect(el.textContent).not.toContain('היקף פעילות');
    expect(el.textContent).not.toContain('שיעור מס החל');
  });

  it('ticks the boxes of fields 2 to 7 from the cells', async () => {
    const el = await renderSheet(options);
    const boxes = (n: number) =>
      [...byTestId(el, `field-${n}`).querySelectorAll('[role="img"]')].map(box => box.textContent);
    expect(boxes(2)).toEqual(['☑', '☐']);
    expect(boxes(5)).toEqual(['☑', '☐']);
    // regulation 10: "לא" is the answer
    expect(boxes(7)).toEqual(['☐', '☑']);
    expect(byTestId(el, 'field-7').textContent).toContain('כן');
    expect(byTestId(el, 'field-7').textContent).toContain('לא');
  });

  it('leaves a field the report cannot answer undecided, with the on-screen "?" marker', async () => {
    const el = await renderSheet(options);
    // field 3 (approval) and field 4 (venture capital) have no value: every box is undecided
    for (const field of [3, 4, 6]) {
      const marks = byTestId(el, `field-${field}`).querySelectorAll(
        '[data-testid="undecided-mark"]',
      );
      expect(marks.length).toBeGreaterThan(0);
      for (const mark of marks) {
        expect(mark.className).toContain('print:hidden');
      }
    }
    // an answered field has none
    expect(byTestId(el, 'field-2').querySelector('[data-testid="undecided-mark"]')).toBeNull();
  });

  it('prints the answers filled in beside their choice', async () => {
    const el = await renderSheet({
      cells: {
        ...pfeAreaACells(),
        'A.f3.status': { textValue: 'כן', source: 'INPUT' },
        'A.f3.authority': { textValue: 'רשות המסים', source: 'INPUT' },
        'A.f4.status': { textValue: 'כן' },
        'A.f4.year': { numberValue: 2019 },
        'A.f6.status': { textValue: 'כן' },
        'A.f6.groupRevenue': { numberValue: 12.5, source: 'INPUT' },
      },
    });
    expect(byTestId(el, 'value-approval-authority').textContent).toBe('רשות המסים');
    expect(byTestId(el, 'value-vc-year').textContent).toBe('2019');
    expect(byTestId(el, 'value-group-revenue').textContent).toBe('12.5');
    const approval = [...byTestId(el, 'field-3').querySelectorAll('[role="img"]')].map(
      box => box.textContent,
    );
    expect(approval).toEqual(['☑', '☐', '☐']);
  });

  it('prints Part E with counts, whole-shekel salaries and the rate as a percent', async () => {
    const el = await renderSheet(options);
    expect(cellText(el, 'E.r31.baseline')).toBe('8');
    expect(cellText(el, 'E.r31.year')).toBe('12.5');
    expect(cellText(el, 'E.r31.changeAmount')).toBe('4.5');
    expect(cellText(el, 'E.r31.changeRate')).toBe('56.25%');
    expect(cellText(el, 'E.r33.baseline')).toBe('1,000,000');
    expect(cellText(el, 'E.r33.changeRate')).toBe('50.00%');
    // a figure that is not known stays blank
    expect(cellText(el, 'E.r32.year')).toBe('');
    expect(byTestId(el, 'part-e-row-33').textContent).toContain('(33) שכר עובדים בישראל');
  });

  it('prints Part F, with the totals, and crosses out what the company may not use', async () => {
    const el = await renderSheet(options);
    expect(cellText(el, 'F.r36.c7_5')).toBe('2,000,000');
    expect(cellText(el, 'F.r38.corp')).toBe('500,000');
    expect(cellText(el, 'F.total.c7_5')).toBe('2,000,000');
    expect(cellText(el, 'F.total.corp')).toBe('500,000');
    // an empty total keeps its double line
    expect(cellText(el, 'F.total.c5')).toBe('\u00a0');
    // only the paper form's own crosses are drawn: row 36 leaves 5%, 7.5%, 8%, 16% and corporate
    expect(crossedCells(el, 36)).toEqual(['c6', 'c12']);
    expect(crossedCells(el, 38)).toEqual(['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16']);
    // an allowed cell with no value is still printed, empty and not crossed
    expect(cellText(el, 'F.r36.corp')).toBe('');
    expect(byTestId(el, 'cell-F.r36.corp').getAttribute('data-crossed')).toBeNull();
    // a crossed cell is empty and carries the X
    const crossed = byTestId(el, 'cell-F.r36.c6');
    expect(crossed.textContent).toBe('');
    expect(crossed.querySelector('svg')).not.toBeNull();
    // the totals are never crossed
    expect(byTestId(el, 'cell-F.total.c5').getAttribute('data-crossed')).toBeNull();
  });

  it('tints, on screen only, an open cell the company’s regime cannot fill, without crossing it', async () => {
    const el = await renderSheet(options);
    // row 36 is open at 5% on the paper form, but this company may use only 7.5% and corporate
    const excluded = byTestId(el, 'cell-F.r36.c5');
    expect(excluded.getAttribute('data-crossed')).toBeNull();
    expect(excluded.querySelector('svg')).toBeNull();
    expect(excluded.className).toContain('bg-gray-100');
    expect(excluded.className).toContain('print:bg-transparent');
    expect(excluded.getAttribute('title')).toBe('Not expected for this company’s regime/area');
    // an allowed cell, and a cell the form crosses out, carry neither
    for (const id of ['F.r36.c7_5', 'F.r36.corp', 'F.r36.c6']) {
      expect(byTestId(el, `cell-${id}`).className).not.toContain('bg-gray-100');
      expect(byTestId(el, `cell-${id}`).getAttribute('title')).toBeNull();
    }
  });

  it('keeps the value and the marker of a cell the form crosses out', async () => {
    const el = await renderSheet({
      cells: { 'F.r36.c6': { numberValue: 12_345, source: 'OVERRIDE', computedNumberValue: null } },
    });
    const cell = byTestId(el, 'cell-F.r36.c6');
    expect(cell.getAttribute('data-crossed')).toBe('true');
    expect(cell.querySelector('svg')).not.toBeNull();
    expect(cell.textContent).toContain('12,345');
    expect(cell.querySelector('[data-testid="cell-source-mark"]')).not.toBeNull();
  });

  it('crosses out the paper form’s crosses in a row the company does not file, and tints the rest', async () => {
    const el = await renderSheet(options);
    for (const row of [35, 37]) {
      expect(crossedCells(el, row)).toEqual(
        F_COLUMNS.filter(
          column => !{ 35: ['c6', 'c7_5', 'c12'], 37: ['corp'] }[row]!.includes(column),
        ),
      );
      // what the form leaves open is empty, tinted and not crossed
      expect(byTestId(el, `cell-F.r${row}.corp`).getAttribute('data-crossed')).toBe(
        row === 35 ? 'true' : null,
      );
    }
    expect(byTestId(el, 'cell-F.r37.corp').className).toContain('bg-gray-100');
    expect(byTestId(el, 'cell-F.r35.c7_5').className).toContain('bg-gray-100');
    for (const row of [35, 37]) {
      const status = byTestId(el, `part-f-row-${row}-status`);
      expect(status.getAttribute('data-status')).toBe('NOT_APPLICABLE');
      expect(status.className).toContain('print:hidden');
      // the row and its label are still printed
      expect(byTestId(el, `part-f-row-${row}`).textContent).toContain(`(${row})`);
    }
    expect(byTestId(el, 'part-f-row-36').querySelector('[data-testid$="-status"]')).toBeNull();
  });

  it('prints the declaration from the profile, and leaves the signature and stamp blank', async () => {
    const el = await renderSheet(options);
    expect(byTestId(el, 'value-declaration-date').textContent).toBe('30/06/2025');
    expect(byTestId(el, 'value-declaration-name').textContent).toBe('דנה לוי');
    expect(byTestId(el, 'value-declaration-role').textContent).toBe('מנהלת כספים');
    const text = byTestId(el, 'form-973-sheet-2').textContent!;
    expect(text).toContain('הצהרה');
    expect(text).toContain('חתימה');
    expect(text).toContain('חותמת');
    expect(text).toContain('תאריך');
  });

  it('shows no note and prints no box for Parts B to D, which do not apply', async () => {
    const el = await renderSheet(options);
    expect(el.querySelector('[data-testid="later-parts-note"]')).toBeNull();
    expect(el.querySelector('[data-testid^="manual-part-"]')).toBeNull();
  });

  it('shows the baseline note only when it comes from an earlier year', async () => {
    const own = await renderSheet(options);
    expect(own.querySelector('[data-testid="baseline-carried"]')).toBeNull();
    cleanup();
    const carried = await renderSheet({ ...options, baselineSourceYear: 2022 });
    const note = byTestId(carried, 'baseline-carried');
    expect(note.textContent).toContain('2022');
    expect(note.className).toContain('print:hidden');
  });
});

describe('Form973Sheet: other regimes', () => {
  it('draws the form’s own 7.5% and 16% columns for a distributed enterprise', async () => {
    const el = await renderSheet({
      cells: {
        ...pfeAreaACells(),
        'A.f2.areaA': { textValue: '☑' },
        'A.f2.other': { textValue: '☑' },
        'F.r36.c16': { numberValue: 750_000 },
      },
      rows: DISTRIBUTED_ROWS,
    });
    const boxes = [...byTestId(el, 'field-2').querySelectorAll('[role="img"]')].map(
      box => box.textContent,
    );
    expect(boxes).toEqual(['☑', '☑']);
    expect(crossedCells(el, 36)).toEqual(['c6', 'c12']);
    expect(cellText(el, 'F.r36.c16')).toBe('750,000');
    // 16% is allowed for a distributed enterprise, 5% still is not
    expect(byTestId(el, 'cell-F.r36.c16').className).not.toContain('bg-gray-100');
    expect(byTestId(el, 'cell-F.r36.c5').className).toContain('bg-gray-100');
  });

  it('prints a technological enterprise’s rows 35 and 37 empty where nothing is placed, and boxes the parts B to D that are not computed', async () => {
    const el = await renderSheet({
      cells: pfeAreaACells(),
      rows: PTE_ROWS,
      laterParts: 'NOT_YET_COMPUTED',
    });
    const note = byTestId(el, 'later-parts-note');
    expect(note.className).toContain('print:hidden');
    expect(note.textContent).toContain('Parts B, C, D');
    // the parts print as headed, empty boxes to fill in by hand
    for (const [part, title] of [
      ['B', 'חלק ב'],
      ['C', 'חלק ג'],
      ['D', 'חלק ד'],
    ]) {
      const box = byTestId(el, `manual-part-${part}`);
      expect(box.textContent).toBe('ימולא ידנית');
      expect(box.closest('section')!.querySelector('h3')!.textContent).toBe(title);
    }
    for (const row of [35, 37]) {
      // the rows are computed now: no "not computed yet" note, and no value where none is placed
      expect(el.querySelector(`[data-testid="part-f-row-${row}-status"]`)).toBeNull();
      expect(cellText(el, `F.r${row}.corp`)).toBe('');
    }
    // the paper form's crosses only; a technological enterprise that is not a special one may use
    // only 7.5% and 12% in row 35, so 6% stays open and tinted
    expect(crossedCells(el, 35)).toEqual(['c5', 'c8', 'c16', 'corp']);
    expect(crossedCells(el, 37)).toEqual(['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16']);
    expect(byTestId(el, 'cell-F.r35.c6').className).toContain('bg-gray-100');
    expect(byTestId(el, 'cell-F.r35.c7_5').className).not.toContain('bg-gray-100');
    // a value typed over a cell still prints
    cleanup();
    const typed = await renderSheet({
      rows: PTE_ROWS,
      laterParts: 'NOT_YET_COMPUTED',
      cells: { 'F.r35.c6': { numberValue: 100_000, source: 'OVERRIDE' } },
    });
    expect(cellText(typed, 'F.r35.c6')).toBe('100,000');
  });

  it('still prints a blank form for a year with no layout', async () => {
    const el = await renderSheet({ version: null });
    expect(byTestId(el, 'value-year').textContent).toBe('2024');
    expect(cellText(el, 'F.r36.c7_5')).toBe('');
    expect(byTestId(el, 'form-973-sheet-2').textContent).toContain('הצהרה');
  });
});

describe('on-screen markers and editing', () => {
  const options: ReportOptions = {
    cells: {
      ...pfeAreaACells(),
      'F.r36.c7_5': {
        numberValue: 1_900_000,
        source: 'OVERRIDE',
        computedNumberValue: 2_000_000,
      },
    },
  };

  it('marks an overridden cell with its computed value, and a profile answer, on screen only', async () => {
    const el = await renderSheet(options);
    const overridden = byTestId(el, 'cell-F.r36.c7_5').querySelector(
      '[data-testid="cell-source-mark"]',
    )!;
    expect(overridden.getAttribute('data-source')).toBe('OVERRIDE');
    expect(overridden.getAttribute('title')).toBe('Overridden; computed value 2,000,000');
    expect(overridden.closest('.print\\:hidden')).not.toBeNull();

    const input = byTestId(el, 'cell-E.r31.baseline').querySelector(
      '[data-testid="cell-source-mark"]',
    )!;
    expect(input.getAttribute('data-source')).toBe('INPUT');
    expect(input.getAttribute('title')).toBe('From the form 973 profile');
    // a computed cell has no mark
    expect(
      byTestId(el, 'cell-F.r38.corp').querySelector('[data-testid="cell-source-mark"]'),
    ).toBeNull();
    // the printed value itself is not touched by the marker
    expect(cellText(el, 'F.r36.c7_5')).toBe('1,900,000');
  });

  it('is read-only without editing: no cell has an edit target', async () => {
    const el = await renderSheet(options, null);
    expect(el.querySelector('[data-testid="cell-edit"]')).toBeNull();
  });

  it('offers an edit target on every cell but the title year and the hand-signed ones', async () => {
    const editing: Form973Editing = {
      overrides: [],
      saving: false,
      saveOverrides: vi.fn(async () => true),
    };
    const el = await renderSheet(options, editing);
    const targets = [...el.querySelectorAll('[data-testid="cell-edit"]')].map(target =>
      target.getAttribute('aria-label'),
    );
    expect(targets).toContain('Edit row 36 c7_5');
    expect(targets).toContain('Edit שם החברה/השותפות');
    expect(targets).toContain('Edit תאריך התאגדות');
    // the declaration is edited in the profile editor only
    expect(targets).not.toContain('Edit תאריך');
    expect(targets).not.toContain('Edit שם');
    expect(targets).not.toContain('Edit תפקיד');
    expect(targets).not.toContain('Edit לשנת המס');
    expect(targets).not.toContain('Edit חתימה');
    expect(targets).not.toContain('Edit חותמת');
    // a crossed-out cell that holds nothing cannot be edited
    expect(targets).not.toContain('Edit row 36 c6');
    // an open cell can, even one the company's regime does not fill, and one that holds nothing
    expect(targets).toContain('Edit row 36 c5');
    expect(targets).toContain('Edit row 36 corp');
    // a total is computed: no override
    expect(targets).not.toContain('Edit total c7_5');
    expect(targets.filter(target => target?.startsWith('Edit total'))).toEqual([]);
    for (const target of el.querySelectorAll('[data-testid="cell-edit"]')) {
      expect(target.closest('.print\\:hidden')).not.toBeNull();
    }
  });
});

describe('findings about a cell', () => {
  const issues: CellIssue[] = [
    {
      id: 'i1',
      ruleId: '973.partF.negative',
      severity: 'ERROR',
      message: 'Negative amount',
      path: 'F.r36.c7_5',
    },
    {
      id: 'i2',
      ruleId: '973.report.other',
      severity: 'INFO',
      message: 'About the report',
      path: null,
    },
  ];

  it('marks the cell a finding is about with a red mark on screen only, and no other cell', async () => {
    const el = await renderSheet({ cells: pfeAreaACells() }, null, issues);
    const marks = el.querySelectorAll('[data-testid="cell-issue-mark"]');
    expect(marks).toHaveLength(1);
    const mark = byTestId(byTestId(el, 'cell-F.r36.c7_5'), 'cell-issue-mark');
    expect(mark.className).toContain('bg-red-600');
    expect(mark.getAttribute('title')).toBe('Negative amount');
    expect(mark.closest('.print\\:hidden')).not.toBeNull();
  });
});

describe('findings and marks you can reach without a click', () => {
  const issues: CellIssue[] = [
    { id: 'i1', ruleId: 'r1', severity: 'ERROR', message: 'Total is off', path: 'F.total.c7_5' },
    {
      id: 'i2',
      ruleId: 'r2',
      severity: 'WARNING',
      message: 'Check the name',
      path: 'DECLARATION.name',
    },
    { id: 'i3', ruleId: 'r3', severity: 'ERROR', message: 'Negative amount', path: 'F.r36.c7_5' },
    { id: 'i4', ruleId: 'r4', severity: 'ERROR', message: 'Crossed but filled', path: 'F.r36.c6' },
  ];
  const editing: Form973Editing = {
    overrides: [],
    saving: false,
    saveOverrides: vi.fn(async () => true),
  };

  it('lets the pointer hover a mark on a cell without an edit target, and shows its message', async () => {
    const el = await renderSheet({ cells: pfeAreaACells() }, editing, issues);
    // a total, a declaration cell and a crossed empty cell have no edit target
    const marks = [...el.querySelectorAll('[data-testid="cell-issue-mark"]')];
    for (const message of ['Total is off', 'Check the name', 'Crossed but filled']) {
      const mark = marks.find(item => item.getAttribute('title') === message)!;
      expect(mark, message).toBeDefined();
      expect(mark.parentElement!.querySelector('[data-testid="cell-edit"]')).toBeNull();
      expect(mark.className).toContain('pointer-events-auto');
      expect(mark.className).not.toContain('pointer-events-none');
    }
  });

  it('shows the marks of a read-only sheet too, hoverable', async () => {
    const el = await renderSheet({ cells: pfeAreaACells() }, null, issues);
    const mark = byTestId(el, 'cell-F.r36.c7_5').querySelector('[data-testid="cell-issue-mark"]')!;
    expect(mark.className).toContain('pointer-events-auto');
    expect(mark.getAttribute('title')).toBe('Negative amount');
  });

  it('puts the source and the findings in the tooltip of the edit target over a cell', async () => {
    const el = await renderSheet(
      {
        cells: {
          ...pfeAreaACells(),
          'F.r36.c7_5': { numberValue: 1, source: 'OVERRIDE', computedNumberValue: 2 },
        },
      },
      editing,
      issues,
    );
    const cell = byTestId(el, 'cell-F.r36.c7_5');
    expect(cell.querySelector('[data-testid="cell-edit"]')!.getAttribute('title')).toBe(
      'Overridden; computed value 2\nNegative amount',
    );
    // the marks sit under the target: they do not take the pointer
    expect(cell.querySelector('[data-testid="cell-issue-mark"]')!.className).toContain(
      'pointer-events-none',
    );
    expect(cell.querySelector('[data-testid="cell-source-mark"]')!.className).toContain(
      'pointer-events-none',
    );
  });
});
