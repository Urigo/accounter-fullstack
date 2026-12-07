import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Form973EditingContext,
  type Form973Editing,
} from '../editing-context.js';
import { Form973Sheet } from '../form-sheet.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import {
  DISTRIBUTED_ROWS,
  F_COLUMNS,
  PTE_ROWS,
  pfeAreaACells,
  sheetData,
  type ReportOptions,
} from './fixtures.js';

afterEach(cleanup);

const renderSheet = (options: ReportOptions = {}, editing: Form973Editing | null = null) =>
  render(
    <Form973EditingContext.Provider value={editing}>
      <Form973Sheet data={sheetData(options)} />
    </Form973EditingContext.Provider>,
  );

const cellText = (el: HTMLElement, cellId: string) => byTestId(el, `cell-${cellId}`).textContent;
const crossedCells = (el: HTMLElement, row: number) =>
  F_COLUMNS.filter(
    column =>
      byTestId(el, `cell-F.r${row}.${column}`).getAttribute('data-crossed') === 'true',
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
    expect(byTestId(el, 'value-year').textContent).toBe('2024');
    expect(byTestId(el, 'value-A.companyName').textContent).toBe('חברת בדיקה בע״מ');
    expect(byTestId(el, 'value-A.fileNumber').textContent).toBe('514000000');
    expect(byTestId(el, 'value-A.address').textContent).toBe('הרצל 1, תל אביב');
    expect(byTestId(el, 'value-A.assessingOffice').textContent).toBe('תל אביב 3');
    expect(byTestId(el, 'value-A.incorporationDate').textContent).toBe('01/02/2015');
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
      const marks = byTestId(el, `field-${field}`).querySelectorAll('[data-testid="undecided-mark"]');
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
    expect(crossedCells(el, 36)).toEqual(['c5', 'c6', 'c8', 'c12', 'c16']);
    expect(crossedCells(el, 38)).toEqual(['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16']);
    // an allowed cell with no value is still printed, empty and not crossed
    expect(cellText(el, 'F.r36.corp')).toBe('');
    // a crossed cell is empty and carries the X
    const crossed = byTestId(el, 'cell-F.r36.c5');
    expect(crossed.textContent).toBe('');
    expect(crossed.querySelector('svg')).not.toBeNull();
    // the totals are never crossed
    expect(byTestId(el, 'cell-F.total.c5').getAttribute('data-crossed')).toBeNull();
  });

  it('crosses out a row the company does not file whole, but still prints it, with an on-screen note', async () => {
    const el = await renderSheet(options);
    for (const row of [35, 37]) {
      expect(crossedCells(el, row)).toEqual(F_COLUMNS);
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

  it('shows no note about Parts B to D, which do not apply', async () => {
    const el = await renderSheet(options);
    expect(el.querySelector('[data-testid="later-parts-note"]')).toBeNull();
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
    expect(crossedCells(el, 36)).toEqual(['c5', 'c6', 'c8', 'c12']);
    expect(cellText(el, 'F.r36.c16')).toBe('750,000');
  });

  it('prints a technological enterprise’s rows 35 and 37 empty where allowed, and notes the later parts', async () => {
    const el = await renderSheet({
      cells: pfeAreaACells(),
      rows: PTE_ROWS,
      laterParts: 'NOT_YET_COMPUTED',
    });
    const note = byTestId(el, 'later-parts-note');
    expect(note.className).toContain('print:hidden');
    expect(note.textContent).toContain('Parts B, C and D');
    for (const row of [35, 37]) {
      expect(byTestId(el, `part-f-row-${row}-status`).getAttribute('data-status')).toBe(
        'NOT_YET_COMPUTED',
      );
      expect(cellText(el, `F.r${row}.corp`)).toBe('');
    }
    // only the columns the company may use stay open
    expect(crossedCells(el, 35)).toEqual(['c5', 'c8', 'c16', 'corp']);
    expect(crossedCells(el, 37)).toEqual(['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16']);
    // a value typed over a row that is not computed yet still prints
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
    expect(targets).toContain('Edit תאריך');
    expect(targets).not.toContain('Edit לשנת המס');
    expect(targets).not.toContain('Edit חתימה');
    expect(targets).not.toContain('Edit חותמת');
    // a crossed-out cell cannot be edited
    expect(targets).not.toContain('Edit הכנסה חייבת מועדפת לרבות המיוחסת לייצור: 5%');
    // an allowed cell that holds nothing can: the report does not send it
    expect(targets).toContain('Edit הכנסה חייבת מועדפת לרבות המיוחסת לייצור: מס חברות');
    // a total is computed: no override
    expect(targets).not.toContain('Edit total c7_5');
    for (const target of el.querySelectorAll('[data-testid="cell-edit"]')) {
      expect(target.closest('.print\\:hidden')).not.toBeNull();
    }
  });
});
