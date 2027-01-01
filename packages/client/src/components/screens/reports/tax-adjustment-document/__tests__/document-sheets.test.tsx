import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSheets_document$key } from '../../../../../relay/__generated__/DocumentSheets_document.graphql.js';
import { fragmentKey } from '../../../../../relay/testing.js';
import { click } from '../../form-973-report/__tests__/dom.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { DocumentSheets } from '../document-sheets.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

const row = (key: string, kind: string, label: string, text: string | null) => ({
  key,
  kind,
  label,
  figure: text === null ? null : { text },
});

/** A made-up company's document: every name and amount here is invented */
const documentFixture = (over: Record<string, unknown> = {}) => ({
  year: 2025,
  status: 'DRAFT',
  company: { name: 'חברה לדוגמה בע"מ', registrationNumber: '515000000' },
  letter: {
    title: 'דוח מיוחד של רואה החשבון',
    addressee: ['לכבוד', 'פקיד השומה'],
    paragraphs: ['פסקה ראשונה.', 'פסקה שנייה.', 'פסקה שלישית.'],
    signerName: 'Example & Co.',
    signerTitle: 'רואי חשבון',
    date: '2026-03-15',
  },
  table: {
    title: 'דוח התאמה לצורכי מס',
    subtitle: 'לשנה שהסתיימה ביום 31 בדצמבר 2025',
    currency: 'ש"ח',
    rows: [
      row('profit', 'OPENING', 'רווח לפי דוח רווח והפסד', '100,000'),
      row('add', 'HEADING', 'הוסף:', null),
      row('fines', 'ITEM', 'קנסות', '1,000'),
      row('addTotal', 'SUBTOTAL', 'סך הכל הוספות', '1,000'),
      row('deduct', 'HEADING', 'הפחת:', null),
      row('reserves', 'ITEM', 'הפרשות', '(2,000)'),
      row('deductTotal', 'SUBTOTAL', 'סך הכל הפחתות', '(2,000)'),
      row('taxableIncome', 'TOTAL', 'הכנסה חייבת', '99,000'),
      row('regularRate', 'SPLIT', 'הכנסה חייבת בשיעור מס 23%', '99,000'),
    ],
  },
  signature: {
    date: '2026-03-16',
    signatories: [{ name: 'Dana Example', title: 'דירקטור' }],
  },
  ...over,
});

async function renderSheets(over: Record<string, unknown> = {}, fetching = false) {
  return render(
    <DocumentSheets
      data={fragmentKey<DocumentSheets_document$key>(documentFixture(over))}
      fetching={fetching}
      toolbar={<button data-testid="toolbar-button">x</button>}
      notice={<p data-testid="notice">note</p>}
    />,
  );
}

describe('DocumentSheets', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('prints two pages, the letter and then the table, in Hebrew, right to left', async () => {
    const el = await renderSheets();
    const sheets = [...el.querySelectorAll<HTMLElement>('article')];
    expect(sheets.map(sheet => sheet.dataset['testid'])).toEqual(['page-letter', 'page-table']);
    for (const [index, sheet] of sheets.entries()) {
      expect(sheet.getAttribute('dir')).toBe('rtl');
      expect(sheet.getAttribute('lang')).toBe('he');
      expect(sheet.className).toContain('font-serif');
      // the table starts a new printed page
      expect(sheet.className.includes('print:break-before-page')).toBe(index > 0);
    }
  });

  it('prints a text all in English left to right, and one with any Hebrew right to left', async () => {
    const el = await renderSheets({
      letter: {
        ...documentFixture().letter,
        addressee: ['Example (UK) Ltd.', 'לכבוד Example Ltd.'],
        paragraphs: ['We examined the report (2025).', 'Example Ltd. היא חברה פרטית.'],
      },
    });
    const directions = (testId: string, selector: string) =>
      [...byTestId(el, testId).querySelectorAll(selector)].map(node => node.getAttribute('dir'));
    expect(directions('letter-addressee', 'bdi')).toEqual(['ltr', 'rtl']);
    expect(directions('letter-body', 'p')).toEqual(['ltr', 'rtl']);
    expect(directions('letter-signer', 'bdi')).toEqual(['ltr']);
    expect(directions('letter-signer-title', 'bdi')).toEqual(['rtl']);
  });

  it('has the covering letter on the first page: date, addressee, title, paragraphs, signer', async () => {
    const el = await renderSheets();
    const page = byTestId(el, 'page-letter');
    expect(byTestId(page, 'letter-date').textContent).toBe('תאריך: 15 במרץ 2026');
    expect(
      [...byTestId(page, 'letter-addressee').querySelectorAll('p')].map(p => p.textContent),
    ).toEqual(['לכבוד', 'פקיד השומה']);
    expect(byTestId(page, 'letter-title').textContent).toBe('דוח מיוחד של רואה החשבון');
    expect(
      [...byTestId(page, 'letter-body').querySelectorAll('p')].map(p => p.textContent),
    ).toEqual(['פסקה ראשונה.', 'פסקה שנייה.', 'פסקה שלישית.']);
    expect(byTestId(page, 'letter-signer').textContent).toBe('Example & Co.\u200e');
    expect(byTestId(page, 'letter-signer-title').textContent).toBe('רואי חשבון');
    // no table on the letter's page
    expect(page.querySelector('table')).toBeNull();
  });

  it('has the heading and the rows of the table on the second page, in order', async () => {
    const el = await renderSheets();
    const page = byTestId(el, 'page-table');
    expect(byTestId(page, 'table-company').textContent).toBe('חברה לדוגמה בע"מ');
    expect(byTestId(page, 'table-registration-number').textContent).toBe('ח.פ. 515000000');
    expect(byTestId(page, 'table-title').textContent).toBe('דוח התאמה לצורכי מס');
    expect(byTestId(page, 'table-subtitle').textContent).toBe('לשנה שהסתיימה ביום 31 בדצמבר 2025');

    const rows = [...byTestId(page, 'table').querySelectorAll<HTMLElement>('tbody tr')];
    expect(rows.map(r => [r.dataset['lineKey'], r.dataset['kind']])).toEqual([
      ['profit', 'OPENING'],
      ['add', 'HEADING'],
      ['fines', 'ITEM'],
      ['addTotal', 'SUBTOTAL'],
      ['deduct', 'HEADING'],
      ['reserves', 'ITEM'],
      ['deductTotal', 'SUBTOTAL'],
      ['taxableIncome', 'TOTAL'],
      ['regularRate', 'SPLIT'],
    ]);
    const amount = (key: string) =>
      page.querySelector(`[data-line-key="${key}"] [data-column="amount"]`);
    expect(amount('profit')?.textContent).toBe('100,000');
    expect(amount('reserves')?.textContent).toBe('(2,000)');
    expect(amount('taxableIncome')?.textContent).toBe('99,000');
    // amounts read left to right inside the Hebrew page, and a heading has none
    expect(amount('profit')?.getAttribute('dir')).toBe('ltr');
    expect(amount('add')).toBeNull();
    // the taxable income stands over a double rule
    expect(amount('taxableIncome')?.className).toContain('border-double');
  });

  it('closes each kind of income with a double rule, and sets the loss carried forward in', async () => {
    const el = await renderSheets({
      table: {
        ...documentFixture().table,
        rows: [
          row('profit', 'OPENING', 'הפסד לפי דוח רווח והפסד', '(200)'),
          row('basketsHeading', 'HEADING', 'התוצאה לצורכי מס לפי סוגי הכנסה:', null),
          row('incomeAtTaxRate', 'BASKET', 'הפסד לצורכי מס בשיעור מס של 7.5%', '(300)'),
          row('businessLossCarried', 'CARRIED', 'הפסד עסקי מועבר לשנים הבאות', '300'),
          row('incomeAtSpecialTaxRate', 'BASKET', 'הכנסה חייבת בשיעור מס של 23%', '100'),
        ],
      },
    });
    const line = (key: string) => el.querySelector<HTMLElement>(`[data-line-key="${key}"]`)!;
    const amount = (key: string) => line(key).querySelector('[data-column="amount"]')!;
    for (const key of ['incomeAtTaxRate', 'incomeAtSpecialTaxRate']) {
      expect(line(key).className).toContain('font-bold');
      expect(amount(key).className).toContain('border-double');
    }
    expect(amount('incomeAtTaxRate').textContent).toBe('(300)');
    expect(line('businessLossCarried').querySelector('td')?.className).toContain('ps-6');
    expect(amount('businessLossCarried').className).not.toContain('border');
  });

  it('has the signature line under the table: date, role, name', async () => {
    const el = await renderSheets();
    const signature = byTestId(byTestId(el, 'page-table'), 'signature');
    expect(byTestId(signature, 'signature-date').textContent).toBe('תאריך: 16 במרץ 2026');
    expect(byTestId(signature, 'signatory-role').textContent).toBe('דירקטור');
    expect(byTestId(signature, 'signatory-name').textContent).toBe('Dana Example');
  });

  it('keeps buttons and notices out of the printed pages', async () => {
    const el = await renderSheets();
    for (const sheet of el.querySelectorAll('article')) {
      expect(sheet.querySelector('button, a, input, details')).toBeNull();
    }
    for (const testId of ['print', 'toolbar-button', 'notice']) {
      expect(byTestId(el, testId).closest('.print\\:hidden')).not.toBeNull();
      expect(byTestId(el, testId).closest('article')).toBeNull();
    }
  });

  it('marks a draft on both pages, and a final copy on none', async () => {
    const draft = await renderSheets();
    expect(
      [...draft.querySelectorAll('[data-testid="draft-mark"]')].map(mark => mark.textContent),
    ).toEqual(['טיוטה', 'טיוטה']);
    cleanup();
    const final = await renderSheets({ status: 'FINAL' });
    expect(final.querySelector('[data-testid="draft-mark"]')).toBeNull();
  });

  it('leaves a line to fill in by hand where a date, a signer or a signatory is missing', async () => {
    const el = await renderSheets({
      company: { name: 'חברה לדוגמה בע"מ', registrationNumber: null },
      letter: { ...documentFixture().letter, date: null, signerName: '', signerTitle: '', addressee: [] },
      signature: { date: null, signatories: [] },
    });
    expect(byTestId(el, 'letter-date').textContent?.trim()).toBe('תאריך:');
    expect(el.querySelector('[data-testid="letter-addressee"]')).toBeNull();
    expect(el.querySelector('[data-testid="letter-signer"]')).toBeNull();
    expect(el.querySelector('[data-testid="table-registration-number"]')).toBeNull();
    expect(byTestId(el, 'signature-date').textContent?.trim()).toBe('תאריך:');
    // one empty signatory block still prints, to sign by hand
    expect(el.querySelectorAll('[data-testid="signatory"]')).toHaveLength(1);
    expect(el.querySelector('[data-testid="signatory-name"]')).toBeNull();
  });

  it('prints with the browser, and not while the document is read again', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const el = await renderSheets();
    await click(byTestId(el, 'print'));
    expect(print).toHaveBeenCalledTimes(1);
    cleanup();
    const reading = await renderSheets({}, true);
    expect((byTestId(reading, 'print') as HTMLButtonElement).disabled).toBe(true);
  });
});
