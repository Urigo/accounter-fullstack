import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StatementsDocument_statements$key } from '../../../../../relay/__generated__/StatementsDocument_statements.graphql.js';
import { fragmentKey } from '../../../../../relay/testing.js';
import { click } from '../../form-973-report/__tests__/dom.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { COMPANY_PROPERTY, DRAFT_PROPERTY, StatementsDocument } from '../statements-document.js';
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
      expect(sheet.className).toContain('font-statements');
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

  it('makes the text between asterisks bold, and takes everything else as text', async () => {
    const el = await renderDocument({
      notes: [
        {
          key: 'policies',
          number: 1,
          title: 'מדיניות חשבונאית',
          blocks: [
            {
              __typename: 'FinancialStatementsTextBlock',
              paragraphs: [
                '**1. בסיס הדיווח**',
                'הפחת מחושב בשיעור של **15%** לשנה <b>לא מודגש</b>.',
              ],
            },
          ],
        },
      ],
    });
    const [heading, body] = [...byTestId(el, 'note-policies').querySelectorAll('p')];
    expect(texts(heading!, 'strong')).toEqual(['1. בסיס הדיווח']);
    expect(heading!.textContent).toBe('1. בסיס הדיווח');
    // a sub-heading stays with the paragraph under it
    expect(heading!.className).toContain('break-after-avoid');
    expect(texts(body!, 'strong')).toEqual(['15%']);
    expect(body!.textContent).toBe('הפחת מחושב בשיעור של 15% לשנה <b>לא מודגש</b>.');
    expect(body!.querySelector('b')).toBeNull();
    expect(body!.className).not.toContain('break-after-avoid');
    // each paragraph is right to left whatever it starts with
    expect(body!.getAttribute('dir')).toBe('rtl');
  });

  it('keeps a caption with the table or the text it leads into', async () => {
    const text = (...paragraphs: string[]) => ({
      __typename: 'FinancialStatementsTextBlock' as const,
      paragraphs,
    });
    const table = {
      __typename: 'FinancialStatementsTableBlock' as const,
      columns: ['סוג'],
      tableRows: [['ציוד']],
      totalRow: false,
      headerGroups: [],
    };
    const el = await renderDocument({
      notes: [
        {
          key: 'captions',
          number: 1,
          title: 'רכוש קבוע',
          blocks: [
            text('פסקה רגילה.', 'הרכב הרכוש הקבוע'),
            table,
            text('**שיעורי הפחת**:', 'להלן הפירוט:', 'פסקה שאחריה אין טבלה.'),
            text('פסקה אחרונה.'),
          ],
        },
      ],
    });
    const kept = [...byTestId(el, 'note-captions').querySelectorAll('p')].map(paragraph =>
      paragraph.className.includes('break-after-avoid'),
    );
    expect(kept).toEqual([false, true, true, true, false, false]);
  });

  it('prints a text all in English left to right, and one with any Hebrew right to left', async () => {
    const el = await renderDocument({
      company: { name: 'Example (UK) Ltd.', registrationNumber: '515000000' },
      notes: [
        {
          key: 'mixed',
          number: 1,
          title: 'כללי',
          blocks: [
            {
              __typename: 'FinancialStatementsTextBlock',
              paragraphs: ['Example (UK) Ltd. sells software.', 'Example Ltd. היא חברה פרטית.'],
            },
          ],
        },
      ],
    });
    const [english, hebrew] = [...byTestId(el, 'note-mixed').querySelectorAll('p')];
    expect(english!.getAttribute('dir')).toBe('ltr');
    expect(hebrew!.getAttribute('dir')).toBe('rtl');
    const name = byTestId(el, 'cover-company').querySelector('bdi')!;
    expect(name.getAttribute('dir')).toBe('ltr');
    expect(name.textContent).toBe('Example (UK) Ltd.');
  });

  it.each([
    ['Example (UK) Ltd.', 'Property (net)', 'ltr'],
    ['דוגמה (ישראל) בע"מ', 'רכוש (נטו)', 'rtl'],
  ])('sets the name and the headings "%s" / "%s" by their own letters', async (name, heading, dir) => {
    const base = statementsFixture({});
    const el = await renderDocument({
      company: { name, registrationNumber: null },
      titles: { ...base.titles, document: heading, balanceSheet: heading },
      contents: [{ key: 'balanceSheet', title: heading }],
      auditorReport: { ...AUDITOR_REPORT, title: heading },
      retainedEarnings: { ...base.retainedEarnings, title: heading },
      notes: [{ key: 'property', number: 1, title: heading, blocks: [] }],
      integralNotesLine: heading,
    });
    const isolated = (parent: Element) =>
      [...parent.querySelectorAll('bdi')].map(bdi => [bdi.textContent, bdi.getAttribute('dir')]);

    const companies = [...el.querySelectorAll('[data-testid="section-company"]')];
    expect(companies).toHaveLength(5);
    for (const company of companies) {
      expect(isolated(company)).toEqual([[name, dir]]);
    }
    const headings = [
      byTestId(el, 'cover-title'),
      byTestId(el, 'section-contents').querySelector('li')!,
      byTestId(el, 'section-auditorReport').querySelector('h3')!,
      byTestId(el, 'section-balanceSheet').querySelector('h3')!,
      byTestId(el, 'section-profitAndLoss').querySelectorAll('h3')[1]!,
      byTestId(el, 'note-property').querySelector('h3')!,
      ...el.querySelectorAll('[data-testid="integral-notes-line"]'),
    ];
    for (const element of headings) {
      expect(isolated(element)).toEqual([[heading, dir]]);
    }
    // the caption and the number of the note stay outside the title's own direction
    expect(byTestId(el, 'note-property').querySelector('h3')!.textContent).toBe(
      `ביאור 1 - ${heading}`,
    );
  });

  it('keeps an English company name left to right in the running header', async () => {
    await renderDocument({ company: { name: 'Example Ltd', registrationNumber: null } });
    expect(document.documentElement.style.getPropertyValue(COMPANY_PROPERTY)).toBe(
      '"\\2066 Example Ltd\\2069 "',
    );
  });

  it('lets a long note flow over pages, and keeps its heading and its tables together', async () => {
    const el = await renderDocument();
    const notes = byTestId(el, 'section-notes');
    for (const note of notes.querySelectorAll('section')) {
      // nothing keeps a whole note on one page, and its boxes are blocks, not flex items
      expect(note.className).not.toContain('break-inside-avoid');
      expect(note.className).not.toContain('flex');
      expect(note.querySelector('h3')!.className).toContain('break-after-avoid');
    }
    const typed = byTestId(notes, 'note-shareCapital').querySelector('[data-block="table"]')!;
    // a short table stays whole; its headings repeat on a page of a long one
    expect(typed.className).toContain('break-inside-avoid');
    expect(typed.querySelector('thead')!.className).toContain('table-header-group');
    expect(typed.querySelector('thead')!.className).toContain('break-after-avoid');
    const breakdown = byTestId(notes, 'breakdown-debtors-0');
    expect(breakdown.className).toContain('break-inside-avoid');
    const rows = [...breakdown.querySelectorAll('tbody tr')];
    expect(rows[0]!.className).toContain('break-after-avoid');
    expect(rows.at(-1)!.className).toContain('break-before-avoid');
    expect(rows.every(row => row.className.includes('break-inside-avoid'))).toBe(true);
  });

  it('splits a long table between its rows, never after the first or before the last', async () => {
    const cells = Array.from({ length: 30 }, (_unused, at) => [`שורה ${at + 1}`, `${at * 100}`]);
    const el = await renderDocument({
      notes: [
        {
          key: 'long',
          number: 1,
          title: 'טבלה ארוכה',
          blocks: [
            {
              __typename: 'FinancialStatementsTableBlock',
              columns: ['פריט', 'סכום'],
              tableRows: cells,
              totalRow: false,
              headerGroups: [],
            },
          ],
        },
      ],
    });
    const table = byTestId(el, 'note-long').querySelector('[data-block="table"]')!;
    expect(table.className).not.toContain('break-inside-avoid');
    const rows = [...table.querySelectorAll('tbody tr')];
    expect(rows[0]!.className).toContain('break-after-avoid');
    expect(rows[1]!.className).toBe('break-inside-avoid');
    expect(rows.at(-1)!.className).toContain('break-before-avoid');
  });

  it('prints the line about the notes under the balance sheet and under the retained earnings', async () => {
    const el = await renderDocument({ integralNotesLine: 'שורה בדויה על הביאורים.' });
    const lines = [...el.querySelectorAll<HTMLElement>('[data-testid="integral-notes-line"]')];
    expect(lines.map(line => line.textContent)).toEqual([
      'שורה בדויה על הביאורים.',
      'שורה בדויה על הביאורים.',
    ]);
    expect(lines.map(line => line.closest('article')?.dataset['testid'])).toEqual([
      'section-balanceSheet',
      'section-profitAndLoss',
    ]);
    for (const line of lines) {
      expect(line.className).toContain('text-xs');
      expect(line.getAttribute('dir')).toBe('rtl');
    }
    // under the balance sheet's table and over who approved it
    const balanceSheet = byTestId(el, 'section-balanceSheet');
    expect(
      byTestId(balanceSheet, 'balance-sheet').compareDocumentPosition(lines[0]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      lines[0]!.compareDocumentPosition(byTestId(balanceSheet, 'approval')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // after the retained earnings movement, not between it and the profit and loss
    expect(
      byTestId(el, 'retained-earnings').compareDocumentPosition(lines[1]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('prints no line about the notes when the server sends none', async () => {
    const el = await renderDocument({ integralNotesLine: null });
    expect(el.querySelector('[data-testid="integral-notes-line"]')).toBeNull();
  });

  it('prints the dividend as the server wrote it, in brackets or plain', async () => {
    const withDividend = (dividend: string, dividendInBrackets: boolean) => ({
      retainedEarnings: {
        title: 'תנועה ביתרת העודפים',
        dividendInBrackets,
        rows: [
          row('ITEM', 'opening', 'יתרת עודפים ליום 1 בינואר', '30,000', '-'),
          row('ITEM', 'dividend', 'בניכוי דיבידנד', dividend, '-'),
          row('TOTAL', 'closing', 'יתרת עודפים ליום 31 בדצמבר', '25,000', '30,000'),
        ],
      },
    });
    const plain = await renderDocument(withDividend('5,000', false));
    expect(cell(byTestId(plain, 'retained-earnings'), 'dividend', 'current').textContent).toBe(
      '5,000',
    );
    expect(rowOf(byTestId(plain, 'retained-earnings'), 'dividend').textContent).toBe(
      'בניכוי דיבידנד5,000-',
    );
    cleanup();
    const bracketed = await renderDocument(withDividend('(5,000)', true));
    expect(cell(byTestId(bracketed, 'retained-earnings'), 'dividend', 'current').textContent).toBe(
      '(5,000)',
    );
  });

  it("prints a line for the auditor's signature only when the settings ask for one", async () => {
    const without = await renderDocument({ auditorReport: AUDITOR_REPORT });
    expect(without.querySelector('[data-testid="auditor-signature-line"]')).toBeNull();
    cleanup();
    const el = await renderDocument({ auditorReport: { ...AUDITOR_REPORT, signatureLine: true } });
    const signature = byTestId(el, 'auditor-signature');
    const line = byTestId(signature, 'auditor-signature-line');
    // the same line as a signatory's, over the signer's name
    const signatoryLine = byTestId(el, 'signatory').firstElementChild!;
    expect(line.firstElementChild?.className).toBe(signatoryLine.className);
    expect(line.className).toContain('w-48');
    expect(signature.firstElementChild).toBe(line);
  });

  it('prints a typed table with an upper header level and its last row as a total', async () => {
    const el = await renderDocument({
      notes: [
        {
          key: 'fixedAssets',
          number: 1,
          title: 'רכוש קבוע',
          blocks: [
            {
              __typename: 'FinancialStatementsTableBlock',
              columns: ['', 'עלות', 'פחת שנצבר', 'יתרה'],
              tableRows: [
                ['מחשבים', '9,000', '3,000', '6,000'],
                ['ריהוט', '4,000', '1,000', '3,000'],
                ['סה"כ', '13,000', '4,000', '9,000'],
              ],
              totalRow: true,
              headerGroups: [
                { label: '', span: 1 },
                { label: 'ליום 31 בדצמבר 2025', span: 3 },
              ],
            },
          ],
        },
      ],
    });
    const table = byTestId(el, 'note-fixedAssets').querySelector('[data-block="table"]')!;
    const groups = [...table.querySelectorAll<HTMLTableCellElement>('[data-header-level] th')];
    expect(groups.map(group => [group.textContent, group.colSpan])).toEqual([
      ['', 1],
      ['ליום 31 בדצמבר 2025', 3],
    ]);
    // the groups are over the columns' own captions
    expect(texts(table, 'thead tr:last-child th')).toEqual(['', 'עלות', 'פחת שנצבר', 'יתרה']);
    const rows = [...table.querySelectorAll<HTMLElement>('tbody tr')];
    expect(rows.map(tableRow => tableRow.dataset['totalRow'])).toEqual([
      undefined,
      undefined,
      'true',
    ]);
    expect(rows[2]!.className).toContain('font-bold');
    expect(rows[2]!.className).toContain('break-before-avoid');
    expect(rows[1]!.className).not.toContain('font-bold');
    expect(rows[2]!.querySelector('td')!.className).toContain('border-t-2');
    expect(rows[1]!.querySelector('td')!.className).not.toContain('border-t-2');
  });

  it('sets the figures of a typed table left to right, so a minus sign stays in front', async () => {
    const el = await renderDocument({
      notes: [
        {
          key: 'movement',
          number: 1,
          title: 'תנועה',
          blocks: [
            {
              __typename: 'FinancialStatementsTableBlock',
              columns: ['פריט', 'סכום', 'שיעור'],
              tableRows: [['הפרשה (Demo)', '-500', '6%-7%']],
              totalRow: false,
              headerGroups: [],
            },
          ],
        },
      ],
    });
    const cells = [...byTestId(el, 'note-movement').querySelectorAll('tbody td')];
    expect(cells.map(td => td.textContent)).toEqual(['הפרשה (Demo)', '-500', '6%-7%']);
    expect(cells.map(td => td.querySelector('bdi[data-figure]')?.getAttribute('dir') ?? null)).toEqual(
      [null, 'ltr', 'ltr'],
    );
  });

  it('dims a document that is an earlier read, and does not print it', async () => {
    const el = await render(
      <StatementsDocument
        data={fragmentKey<StatementsDocument_statements$key>(statementsFixture())}
        fetching={false}
        stale
      />,
    );
    expect((byTestId(el, 'print') as HTMLButtonElement).disabled).toBe(true);
    expect(byTestId(el, 'section-cover').parentElement?.className).toContain('opacity-60');
  });

  it('prints a typed table with no total and one header level as it was', async () => {
    const el = await renderDocument();
    const table = byTestId(el, 'note-shareCapital').querySelector('[data-block="table"]')!;
    expect(table.querySelector('[data-header-level]')).toBeNull();
    expect(table.querySelector('[data-total-row]')).toBeNull();
    expect(table.querySelectorAll('thead tr')).toHaveLength(1);
  });

  it('prints a subtotal with no caption as a figure under its rule', async () => {
    const el = await renderDocument({
      profitAndLoss: {
        rows: [
          row('ITEM', 'revenues', 'הכנסות', '60,000', '40,000'),
          row('ITEM', 'costOfRevenues', 'עלות ההכנסות', '20,000', '10,000'),
          row('SUBTOTAL', 'grossProfit', '', '40,000', '30,000'),
        ],
      },
    });
    const table = byTestId(el, 'profit-and-loss');
    const subtotal = rowOf(table, 'grossProfit');
    expect(subtotal.querySelector('td')!.textContent).toBe('');
    expect(cell(table, 'grossProfit', 'current').textContent).toBe('40,000');
    expect(cell(table, 'grossProfit', 'current').firstElementChild!.className).toContain(
      'border-t',
    );
    expect(cell(table, 'grossProfit', 'prior').textContent).toBe('30,000');
  });

  it('prints the title of a note that has no blocks', async () => {
    const el = await renderDocument({
      notes: [{ key: 'events', number: 1, title: 'אירועים לאחר תאריך המאזן', blocks: [] }],
    });
    const note = byTestId(el, 'note-events');
    expect(texts(note, 'h3')).toEqual(['ביאור 1 - אירועים לאחר תאריך המאזן']);
    expect(note.children).toHaveLength(1);
  });

  it('takes every caption the settings can word from the server', async () => {
    const el = await renderDocument({
      titles: {
        document: 'דוחות שנתיים',
        balanceSheet: 'דוח על המצב הכספי',
        profitAndLoss: 'דוח על הרווח הכולל',
        notes: 'באורים לדוחות',
        contents: 'תוכן',
        note: 'באור',
        currency: 'אלפי ש"ח',
      },
      contents: [
        { key: 'balanceSheet', title: 'דוח על המצב הכספי' },
        { key: 'profitAndLoss', title: 'דוח על הרווח הכולל' },
        { key: 'notes', title: 'באורים לדוחות' },
      ],
      integralNotesLine: null,
    });
    const cover = byTestId(el, 'section-cover').textContent;
    expect(cover).toContain('דוחות שנתיים');
    expect(cover).not.toContain('דוחות כספיים');
    expect(texts(byTestId(el, 'section-contents'), 'header h3')).toEqual(['תוכן']);
    expect(texts(byTestId(el, 'section-contents'), 'li')).toEqual([
      'דוח על המצב הכספי',
      'דוח על הרווח הכולל',
      'באורים לדוחות',
    ]);
    expect(texts(byTestId(el, 'section-balanceSheet'), 'header h3')).toEqual(['דוח על המצב הכספי']);
    expect(texts(byTestId(el, 'section-profitAndLoss'), 'header h3')).toEqual([
      'דוח על הרווח הכולל',
    ]);
    expect(texts(byTestId(el, 'section-notes'), 'header h3')).toEqual(['באורים לדוחות']);
    expect(texts(el, '[data-testid="note-heading"]')).toEqual(['באור', 'באור']);
    expect(texts(byTestId(el, 'section-notes'), 'section > h3')[0]).toBe('באור 1 - כללי');
    const currencies = texts(el, '[data-heading="currency"]');
    expect(currencies.length).toBeGreaterThan(0);
    expect(new Set(currencies)).toEqual(new Set(['אלפי ש"ח']));
    // none of the standard captions is left anywhere in the document
    const whole = el.textContent ?? '';
    for (const standard of ['מאזן', 'דוח רווח והפסד', 'ביאור', 'תוכן העניינים']) {
      expect(whole).not.toContain(standard);
    }
  });

  it('hands the company name to the printed page for its running header', async () => {
    const el = await renderDocument();
    expect(byTestId(el, 'statements-document').className).toContain('financial-statements-document');
    expect(document.documentElement.style.getPropertyValue(COMPANY_PROPERTY)).toBe(
      '"אקמה תוכנה בע\\22 מ"',
    );
    cleanup();
    expect(document.documentElement.style.getPropertyValue(COMPANY_PROPERTY)).toBe('');
  });

  it('hands the draft mark to every printed page, and none once the statements are final', async () => {
    const el = await renderDocument();
    expect(document.documentElement.style.getPropertyValue(DRAFT_PROPERTY)).toBe('"טיוטה"');
    // the marks in the page stay: the screen shows them, and so does a browser with no margin boxes
    expect(el.querySelectorAll('[data-testid="draft-mark"]')).toHaveLength(5);
    cleanup();
    expect(document.documentElement.style.getPropertyValue(DRAFT_PROPERTY)).toBe('');
    await renderDocument({ status: 'FINAL' });
    expect(document.documentElement.style.getPropertyValue(DRAFT_PROPERTY)).toBe('""');
  });

  it('says which browsers print the page header, the numbers and the draft mark', async () => {
    const el = await renderDocument();
    const hint = byTestId(el, 'print-hint');
    expect(hint.textContent).toContain('Chrome and Edge');
    expect(hint.className).toContain('print:hidden');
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
