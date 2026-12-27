import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StatementsDocument_statements$key } from '../../../../../relay/__generated__/StatementsDocument_statements.graphql.js';
import { fragmentKey } from '../../../../../relay/testing.js';
import { click } from '../../form-973-report/__tests__/dom.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { StatementsDocument } from '../statements-document.js';
import { AUDITOR_REPORT, row, statementsFixture } from './document-fixture.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

async function renderDocument(over: Record<string, unknown> = {}, fetching = false) {
  return render(
    <StatementsDocument
      data={fragmentKey<StatementsDocument_statements$key>(statementsFixture(over))}
      fetching={fetching}
    />,
  );
}

const texts = (el: Element, selector: string): string[] =>
  [...el.querySelectorAll(selector)].map(node => node.textContent ?? '');

const rowOf = (table: HTMLElement, key: string): HTMLElement => {
  const found = table.querySelector<HTMLElement>(`[data-line-key="${key}"]`);
  if (!found) {
    throw new Error(`No row "${key}"`);
  }
  return found;
};

const cell = (table: HTMLElement, key: string, column: string): HTMLElement =>
  rowOf(table, key).querySelector<HTMLElement>(`[data-column="${column}"]`)!;

describe('StatementsDocument', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('prints each section on a sheet of its own, in Hebrew, right to left', async () => {
    const el = await renderDocument();
    const sheets = [...el.querySelectorAll<HTMLElement>('article')];
    expect(sheets.map(sheet => sheet.dataset['testid'])).toEqual([
      'section-cover',
      'section-contents',
      'section-balanceSheet',
      'section-profitAndLoss',
      'section-notes',
    ]);
    for (const [index, sheet] of sheets.entries()) {
      expect(sheet.getAttribute('dir')).toBe('rtl');
      expect(sheet.getAttribute('lang')).toBe('he');
      expect(sheet.className).toContain('font-serif');
      // every section after the cover starts a new printed page
      expect(sheet.className.includes('print:break-before-page')).toBe(index > 0);
    }
  });

  it('has the company, its registration number, the title and the draft mark on the cover', async () => {
    const el = await renderDocument();
    const cover = byTestId(el, 'section-cover');
    expect(byTestId(cover, 'cover-company').textContent).toBe('אקמה תוכנה בע"מ');
    expect(byTestId(cover, 'registration-number').textContent).toBe('ח.פ. 515000000');
    expect(cover.textContent).toContain('דוחות כספיים');
    expect(cover.textContent).toContain('ליום 31 בדצמבר 2025');
    expect(byTestId(cover, 'draft-mark').textContent).toBe('טיוטה');
    // and every other sheet carries the mark too
    expect(el.querySelectorAll('[data-testid="draft-mark"]')).toHaveLength(5);
  });

  it('has no draft mark once the statements are final, and no number for a company without one', async () => {
    const el = await renderDocument({
      status: 'FINAL',
      company: { name: 'אקמה תוכנה בע"מ', registrationNumber: null },
    });
    expect(el.querySelector('[data-testid="draft-mark"]')).toBeNull();
    expect(el.querySelector('[data-testid="registration-number"]')).toBeNull();
  });

  it('lists the contents', async () => {
    const el = await renderDocument();
    const contents = byTestId(el, 'section-contents');
    expect(contents.querySelector('h3')?.textContent).toBe('תוכן העניינים');
    expect(texts(contents, 'li')).toEqual(['מאזן', 'דוח רווח והפסד', 'ביאורים לדוחות הכספיים']);
  });

  it("prints the auditor's report only when there is one", async () => {
    const without = await renderDocument();
    expect(without.querySelector('[data-testid="section-auditorReport"]')).toBeNull();
    cleanup();

    const el = await renderDocument({ auditorReport: AUDITOR_REPORT });
    const report = byTestId(el, 'section-auditorReport');
    expect(report.querySelector('h3')?.textContent).toBe('דוח רואה החשבון המבקר');
    expect(texts(report, 'div > p.text-justify')).toEqual(AUDITOR_REPORT.paragraphs);
    expect(texts(byTestId(report, 'auditor-signature'), 'p')).toEqual([
      "כהן ושות'",
      'רואי חשבון',
      'תאריך: 20 במרץ 2026',
    ]);
    // after the contents, before the balance sheet
    expect([...el.querySelectorAll('article')].map(sheet => sheet.dataset['testid'])[2]).toBe(
      'section-auditorReport',
    );
  });

  it('heads the balance sheet with the note column, the two dates and the currency', async () => {
    const el = await renderDocument();
    const sheet = byTestId(el, 'section-balanceSheet');
    expect(texts(sheet, 'header h3, header p')).toEqual([
      'אקמה תוכנה בע"מ',
      'מאזן',
      'ליום 31 בדצמבר 2025',
    ]);
    const table = byTestId(sheet, 'balance-sheet');
    expect(byTestId(table, 'note-heading').textContent).toBe('ביאור');
    expect(texts(table, '[data-heading="year"]')).toEqual(['31 בדצמבר 2025', '31 בדצמבר 2024']);
    expect(texts(table, '[data-heading="currency"]')).toEqual(['ש"ח', 'ש"ח']);
  });

  it('prints the rows by their kind, with both years', async () => {
    const el = await renderDocument();
    const table = byTestId(el, 'balance-sheet');
    expect(texts(table, 'tbody tr').length).toBe(7);

    const heading = rowOf(table, 'currentAssetsHeading');
    expect(heading.className).toContain('font-bold');
    expect(cell(table, 'currentAssetsHeading', 'current').textContent).toBe('');

    expect(rowOf(table, 'cash').className).not.toContain('font-bold');
    expect(cell(table, 'cash', 'current').textContent).toBe('46,000');
    expect(cell(table, 'cash', 'prior').textContent).toBe('16,000');

    const subtotal = cell(table, 'currentAssets', 'current').firstElementChild!;
    expect(subtotal.className).toContain('border-t');
    expect(subtotal.className).not.toContain('border-double');

    expect(rowOf(table, 'totalAssets').className).toContain('font-bold');
    expect(cell(table, 'totalAssets', 'prior').firstElementChild!.className).toContain(
      'border-double',
    );

    // no row is split between two pages
    for (const tr of table.querySelectorAll('tbody tr')) {
      expect(tr.className).toContain('break-inside-avoid');
    }
  });

  it('prints a figure as the server wrote it: brackets, a dash, tabular and left to right', async () => {
    const el = await renderDocument();
    const table = byTestId(el, 'balance-sheet');
    expect(rowOf(table, 'retainedEarnings').textContent).toContain('יתרת הפסד');
    const bracketed = cell(table, 'retainedEarnings', 'current').firstElementChild!;
    expect(bracketed.textContent).toBe('(4,000)');
    expect(bracketed.getAttribute('dir')).toBe('ltr');
    expect(bracketed.className).toContain('tabular-nums');
    expect(bracketed.className).toContain('text-end');
    expect(cell(table, 'customers', 'prior').textContent).toBe('-');
  });

  it('puts the note number in its column and the footnote marker on the label', async () => {
    const el = await renderDocument();
    const table = byTestId(el, 'balance-sheet');
    expect(cell(table, 'debtors', 'note').textContent).toBe('2');
    expect(cell(table, 'cash', 'note').textContent).toBe('');
    expect(rowOf(table, 'customers').querySelector('sup')?.textContent).toBe('*');
    expect(rowOf(table, 'cash').querySelector('sup')).toBeNull();
    // only the footnote a row of the section refers to, under its table
    expect(texts(byTestId(table, 'footnotes'), 'li')).toEqual(['*סווג מחדש.']);
    expect(byTestId(el, 'profit-and-loss').querySelector('[data-testid="footnotes"]')).toBeNull();
  });

  it('prints one column when there are no comparatives', async () => {
    const el = await renderDocument({ hasComparatives: false });
    for (const testId of ['balance-sheet', 'profit-and-loss', 'retained-earnings']) {
      const table = byTestId(el, testId);
      expect(table.querySelectorAll('[data-heading="year"]')).toHaveLength(1);
      expect(table.querySelector('[data-column="prior"]')).toBeNull();
      expect(table.querySelectorAll('[data-column="current"]').length).toBeGreaterThan(0);
    }
    expect(texts(byTestId(el, 'balance-sheet'), '[data-heading="year"]')).toEqual([
      '31 בדצמבר 2025',
    ]);
    expect(byTestId(el, 'breakdown-debtors-0').querySelector('[data-column="prior"]')).toBeNull();
  });

  it('leaves the cells blank for a statement with no template', async () => {
    const el = await renderDocument({
      profitAndLoss: { rows: [row('ITEM', 'revenues', 'הכנסות'), row('TOTAL', 'netProfit', 'רווח לתקופה')] },
    });
    const table = byTestId(el, 'profit-and-loss');
    expect(rowOf(table, 'revenues').textContent).toBe('הכנסות');
    expect(cell(table, 'revenues', 'current').textContent).toBe('');
    expect(cell(table, 'netProfit', 'prior').textContent).toBe('');
  });

  it('prints the approval date in words and a line for each signatory', async () => {
    const el = await renderDocument();
    const approval = byTestId(el, 'approval');
    expect(approval.textContent).toContain('תאריך אישור הדוחות הכספיים: 15 במרץ 2026');
    const signatories = approval.querySelectorAll<HTMLElement>('[data-testid="signatory"]');
    expect(signatories).toHaveLength(1);
    expect(texts(signatories[0]!, 'p')).toEqual(['דנה לוי', 'דירקטורית']);
    // the line to sign on
    expect(signatories[0]!.querySelector('span.border-b')).toBeTruthy();
  });

  it('leaves a line to write the approval date on when it is not set', async () => {
    const el = await renderDocument({ approval: { date: null, signatories: [] } });
    const approval = byTestId(el, 'approval');
    expect(approval.querySelector('[data-testid="approved-on"]')).toBeNull();
    expect(approval.querySelector('span.border-b')).toBeTruthy();
    expect(approval.querySelector('[data-testid="signatory"]')).toBeNull();
  });

  it('heads the profit and loss with the years, and prints the retained earnings under it', async () => {
    const el = await renderDocument();
    const sheet = byTestId(el, 'section-profitAndLoss');
    const table = byTestId(sheet, 'profit-and-loss');
    expect(table.querySelector('thead tr')?.textContent).toBe('לשנה שהסתיימה ביום 31 בדצמבר');
    expect(texts(table, '[data-heading="year"]')).toEqual(['2025', '2024']);
    expect(cell(table, 'netProfit', 'current').textContent).toBe('40,000');

    expect(sheet.textContent).toContain('תנועה ביתרת העודפים');
    const movement = byTestId(sheet, 'retained-earnings');
    expect(texts(movement, '[data-heading="year"]')).toEqual(['2025', '2024']);
    expect(movement.querySelector('[data-testid="note-heading"]')).toBeNull();
    expect(cell(movement, 'closing', 'current').textContent).toBe('70,000');
    expect(cell(movement, 'opening', 'prior').textContent).toBe('-');
  });

  it('leaves the retained earnings out when the settings have none', async () => {
    const el = await renderDocument({ retainedEarnings: null });
    expect(el.querySelector('[data-testid="retained-earnings"]')).toBeNull();
  });

  it('prints a note of each kind: a text, a breakdown with its total, a typed table', async () => {
    const el = await renderDocument();
    const notes = byTestId(el, 'section-notes');
    expect(texts(notes, 'section > h3')).toEqual([
      'ביאור 1 - כללי',
      'ביאור 2 - חייבים ויתרות חובה',
      'ביאור 3 - הון מניות',
    ]);

    expect(texts(byTestId(notes, 'note-general'), '[data-block="text"] p')).toEqual([
      'אקמה תוכנה בע"מ עוסקת בפיתוח תוכנה.',
      'החברה הוקמה בשנת 2019.',
    ]);

    const breakdown = byTestId(notes, 'breakdown-debtors-0');
    expect(texts(breakdown, '[data-heading="year"]')).toEqual(['2025', '2024']);
    expect(texts(breakdown, 'tbody tr')).toEqual([
      'מוסדות ממשלתיים2,0002,000',
      'הוצאות מראש1,000-',
      'סה"כ3,0002,000',
    ]);
    expect(rowOf(breakdown, 'debtors').className).toContain('font-bold');

    const typed = byTestId(notes, 'note-shareCapital').querySelector('[data-block="table"]')!;
    expect(texts(typed, 'th')).toEqual(['', 'רשום', 'מונפק ונפרע']);
    expect(texts(typed, 'tbody td')).toEqual(['מניות רגילות בנות 1 ש"ח', '10,000', '1,000']);
  });

  it('has no notes section when no note prints', async () => {
    const el = await renderDocument({ notes: [] });
    expect(el.querySelector('[data-testid="section-notes"]')).toBeNull();
  });

  it("prints through the browser, and keeps the button off the paper", async () => {
    window.print ??= () => undefined;
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const el = await renderDocument();
    const button = byTestId(el, 'print') as HTMLButtonElement;
    expect(button.parentElement?.className).toContain('print:hidden');
    await click(button);
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('cannot be printed while it is read again', async () => {
    const el = await renderDocument({}, true);
    expect((byTestId(el, 'print') as HTMLButtonElement).disabled).toBe(true);
  });
});
