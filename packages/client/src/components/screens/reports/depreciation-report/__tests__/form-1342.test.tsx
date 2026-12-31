import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DepreciationForm1342RowKind,
  DepreciationForm1342SubColumnKey,
} from '../../../../../gql/schema-types.js';
import type {
  Form1342_form$data,
  Form1342_form$key,
} from '../../../../../relay/__generated__/Form1342_form.graphql.js';
import { fragmentKey } from '../../../../../relay/testing.js';
import { Form1342 } from '../form-1342.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

type Form = Omit<Form1342_form$data, ' $fragmentType'>;
type Row = Form['rows'][number];

const emptyRow = {
  label: null,
  description: null,
  purchaseDate: null,
  activationDate: null,
  originalCost: null,
  yearChanges: null,
  totalDepreciableCost: null,
  statutoryRate: null,
  claimedRate: null,
  yearDepreciation: null,
  pastAccumulatedDepreciation: null,
  totalDepreciation: null,
  netValue: null,
  notes: [],
} satisfies Omit<Row, 'id' | 'kind'>;

/** A hand-built model, shaped like the server's `buildForm1342` output */
function buildForm(overrides: Partial<Form> = {}): Form {
  return {
    texts: {
      formNumber: 'טופס 1342 (יא)',
      ordinance: 'פקודת מס הכנסה',
      regulations: 'תקנות מס הכנסה (פחת)',
      subtitle: 'פרטים על נכסים שניתן לתבוע עבורם פחת',
      assessingOfficeLabel: 'משרד פקיד השומה:',
      taxFileNumberLabel: 'מספר תיק:',
      nameLabel: 'שם:',
      taxYearLabel: 'שנת המס:',
      groupHeadings: [
        { label: 'פרטי הנכסים ומחירם', firstColumn: 1, lastColumn: 4 },
        { label: 'הפחת', firstColumn: 5, lastColumn: 9 },
        { label: 'יתרה להפחתה', firstColumn: 10, lastColumn: 10 },
        { label: 'הערות', firstColumn: 11, lastColumn: 11 },
      ],
      totalDepreciationLabel: 'סה"כ פחת',
      representativeLabel: 'שם המייצג לזיהוי בלבד:',
    },
    columns: Array.from({ length: 11 }, (_, index) => ({
      number: index + 1,
      label: `טור-${index + 1}`,
      formulaHint: index + 1 === 4 ? '(טור 2+3)' : null,
      subColumns:
        index === 0
          ? [
              {
                key: DepreciationForm1342SubColumnKey.Description,
                label: 'רשימת הנכסים ותיאורם',
              },
              {
                key: DepreciationForm1342SubColumnKey.PurchaseDate,
                label: 'תאריך הרכישה או השינוי',
              },
              {
                key: DepreciationForm1342SubColumnKey.ActivationDate,
                label: 'תאריך הפעלת הנכס',
              },
            ]
          : null,
    })),
    header: {
      taxFileNumber: '515151515',
      name: 'חברה לדוגמה בע"מ',
      taxYear: 2025,
      assessingOffice: 'תל אביב 4',
    },
    rows: [
      {
        ...emptyRow,
        id: 'h1',
        kind: DepreciationForm1342RowKind.CategoryHeader,
        label: 'קבוצה 1 - מחשבים',
        statutoryRate: 33,
      },
      {
        ...emptyRow,
        id: 'a1',
        kind: DepreciationForm1342RowKind.Asset,
        description: 'MacBook Pro',
        purchaseDate: '2025-04-01',
        activationDate: '2025-04-03',
        yearChanges: 12_345,
        totalDepreciableCost: 12_345,
        statutoryRate: 33,
        claimedRate: 32.94,
        yearDepreciation: 4067,
        pastAccumulatedDepreciation: 0,
        totalDepreciation: 4067,
        netValue: 8278,
        notes: [
          { code: 'מכ', text: '01/12/2025 ₪5,000' },
          { code: null, text: 'חלק שנה' },
        ],
      },
      {
        ...emptyRow,
        id: 't1',
        kind: DepreciationForm1342RowKind.CategoryTotal,
        label: 'סה"כ לקבוצה מחשבים',
        yearChanges: 12_345,
        totalDepreciableCost: 12_345,
        yearDepreciation: 4067,
        pastAccumulatedDepreciation: 0,
        totalDepreciation: 4067,
        netValue: 8278,
      },
      {
        ...emptyRow,
        id: 'h2',
        kind: DepreciationForm1342RowKind.CategoryHeader,
        label: 'קבוצה 2 - ציוד',
        statutoryRate: 12.5,
      },
      {
        ...emptyRow,
        id: 'a2',
        kind: DepreciationForm1342RowKind.Asset,
        description: 'שולחן',
        purchaseDate: '2021-11-18',
        activationDate: '2021-11-18',
        originalCost: 1667,
        totalDepreciableCost: 1667,
        statutoryRate: 12.5,
        claimedRate: 12.5,
        yearDepreciation: 208,
        pastAccumulatedDepreciation: 247,
        totalDepreciation: 455,
        netValue: 1212,
      },
      {
        ...emptyRow,
        id: 't2',
        kind: DepreciationForm1342RowKind.CategoryTotal,
        label: 'סה"כ לקבוצה ציוד',
        originalCost: 1667,
        totalDepreciableCost: 1667,
        yearDepreciation: 208,
        pastAccumulatedDepreciation: 247,
        totalDepreciation: 455,
        netValue: 1212,
      },
      {
        ...emptyRow,
        id: 'g',
        kind: DepreciationForm1342RowKind.GrandTotal,
        label: 'סה"כ כללי',
        originalCost: 1667,
        yearChanges: 12_345,
        totalDepreciableCost: 14_012,
        yearDepreciation: 4275,
        pastAccumulatedDepreciation: 247,
        totalDepreciation: 4522,
        netValue: 9490,
      },
    ],
    totalYearDepreciation: 4275,
    footer: {
      instructionsHeading: "הנחיות לטור מס'",
      instructions: [
        { column: 1, label: 'טור 1', text: 'הנחיה לטור הראשון' },
        { column: 3, label: 'טור 3', text: 'הנחיה לטור השלישי' },
        { column: 4, label: 'טור 4', text: 'הנחיה לטור הרביעי' },
        { column: 6, label: 'טור 6', text: 'הנחיה לטור השישי' },
      ],
      notesKeyHeading: 'מפתח הערות',
      notesKey: [
        { code: '*', text: 'חישוב לפי יתרה פוחתת' },
        { code: 'מכ', text: 'הנכס נמכר בתאריך ... בתמורה לסך של ...' },
        { code: 'גר', text: 'הנכס נגרע בתאריך ...' },
      ],
      representative: { line: 'שם המייצג לזיהוי בלבד: רו"ח ישראל ישראלי מ.ר. 12345' },
      generatedLine: 'הופק בתאריך 29/11/2026 בשעה 14:05 ע"י מערכת אקאונטר',
    },
    ...overrides,
  };
}

let container: HTMLDivElement;
let root: Root;

const render = (form: Form) => {
  act(() => {
    root.render(<Form1342 data={fragmentKey<Form1342_form$key>(form)} />);
  });
};

const text = (element: Element | null | undefined) =>
  element?.textContent?.replaceAll(/\s+/g, ' ').trim();

const article = () => container.querySelector('article')!;
const bodyRows = () => [...container.querySelectorAll('tbody tr[data-kind]')];
const row = (kind: string, index = 0) =>
  container.querySelectorAll(`tbody tr[data-kind="${kind}"]`)[index];
/** The cells of a row, as text */
const cells = (tr: Element) => [...tr.querySelectorAll('td')].map(text);

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('Form1342', () => {
  it('is a Hebrew, right-to-left document', () => {
    render(buildForm());

    expect(article().getAttribute('dir')).toBe('rtl');
    expect(article().getAttribute('lang')).toBe('he');
  });

  it('shows the title block and the header box', () => {
    render(buildForm());

    const header = article().querySelector('header')!;
    expect(text(header)).toContain('טופס 1342 (יא)');
    expect(text(header)).toContain('פקודת מס הכנסה');
    expect(text(header)).toContain('תקנות מס הכנסה (פחת)');
    expect(text(container.querySelector('[data-assessing-office]'))).toBe(
      'משרד פקיד השומה: תל אביב 4',
    );

    // the labels are printed as the model gives them, with their own colon and no other
    const box = text(container.querySelector('[data-header-box]'));
    expect(box).toContain('מספר תיק:515151515');
    expect(box).toContain('שם:חברה לדוגמה בע"מ');
    expect(box).toContain('שנת המס:2025');
    expect(box).not.toContain('::');
  });

  it('leaves a blank line for the assessing office when there is none', () => {
    render(buildForm({ header: { ...buildForm().header, assessingOffice: null } }));

    const office = container.querySelector('[data-assessing-office]')!;
    expect(text(office)).toBe('משרד פקיד השומה:');
    expect(office.querySelector('[data-blank]')).not.toBeNull();
  });

  it('heads the table with group headings, column numbers and labels', () => {
    render(buildForm());

    const [groups, numbers, labels] = [...container.querySelectorAll('thead tr')];
    expect(
      [...groups.querySelectorAll('th')].map(th => [text(th), th.getAttribute('colspan')]),
    ).toEqual([
      ['פרטי הנכסים ומחירם', '6'],
      ['הפחת', '5'],
      ['יתרה להפחתה', '1'],
      ['הערות', '1'],
    ]);
    expect([...numbers.querySelectorAll('th')].map(text)).toEqual(
      Array.from({ length: 11 }, (_, index) => String(index + 1)),
    );
    expect(numbers.querySelector('th')?.getAttribute('colspan')).toBe('3');
    const labelCells = [...labels.querySelectorAll('th')].map(text);
    expect(labelCells).toHaveLength(13);
    expect(labelCells.slice(0, 3)).toEqual([
      'רשימת הנכסים ותיאורם',
      'תאריך הרכישה או השינוי',
      'תאריך הפעלת הנכס',
    ]);
    expect(labelCells[5]).toBe('טור-4(טור 2+3)');
  });

  it('renders every row in order, with heading and total rows bold', () => {
    render(buildForm());

    expect(bodyRows().map(tr => tr.getAttribute('data-kind'))).toEqual([
      'CATEGORY_HEADER',
      'ASSET',
      'CATEGORY_TOTAL',
      'CATEGORY_HEADER',
      'ASSET',
      'CATEGORY_TOTAL',
      'GRAND_TOTAL',
    ]);
    for (const tr of bodyRows()) {
      expect(tr.classList.contains('font-bold')).toBe(tr.getAttribute('data-kind') !== 'ASSET');
    }
  });

  it('formats an asset row: dates, amounts, rates and notes', () => {
    render(buildForm());

    expect(cells(row('ASSET'))).toEqual([
      'MacBook Pro',
      '01/04/2025',
      '03/04/2025',
      '',
      '12,345',
      '12,345',
      '33%',
      '32.9%',
      '4,067',
      '-',
      '4,067',
      '8,278',
      'מכ - 01/12/2025 ₪5,000חלק שנה',
    ]);
    const notes = [...row('ASSET').querySelectorAll('[data-note]')].map(text);
    expect(notes).toEqual(['מכ - 01/12/2025 ₪5,000', 'חלק שנה']);
    // numbers, rates and dates stay left-to-right inside the RTL form
    const purchaseDate = row('ASSET').querySelectorAll('td')[1].querySelector('span');
    expect(purchaseDate?.getAttribute('dir')).toBe('ltr');
    expect(row('ASSET').querySelector('td span')?.getAttribute('dir')).toBe('auto');
  });

  it('lays out column 1 of an asset row in the order of the sub-columns the model gives', () => {
    const form = buildForm();
    const [description, purchaseDate, activationDate] = form.columns[0].subColumns!;
    render(
      buildForm({
        columns: [
          { ...form.columns[0], subColumns: [activationDate, description, purchaseDate] },
          ...form.columns.slice(1),
        ],
      }),
    );

    expect(cells(row('ASSET')).slice(0, 3)).toEqual(['03/04/2025', 'MacBook Pro', '01/04/2025']);
  });

  it('prints a zero amount as "-", a negative one with its minus sign, and a missing one blank', () => {
    const form = buildForm();
    const asset = form.rows.find(r => r.id === 'a2')!;
    render(
      buildForm({
        rows: [
          {
            ...asset,
            originalCost: 0,
            yearChanges: -4200,
            totalDepreciableCost: null,
            yearDepreciation: 0,
          },
        ],
        totalYearDepreciation: 0,
      }),
    );

    const [, , , originalCost, yearChanges, totalCost, , , yearDepreciation] = [
      ...row('ASSET').querySelectorAll('td'),
    ];
    expect(text(originalCost)).toBe('-');
    expect(text(yearChanges)).toBe('-4,200');
    // the minus sign stays on the left of the number inside the RTL form
    expect(yearChanges.querySelector('span')?.getAttribute('dir')).toBe('ltr');
    expect(text(totalCost)).toBe('');
    expect(totalCost.querySelector('span')).toBeNull();
    expect(text(yearDepreciation)).toBe('-');
    const box = [...container.querySelectorAll('[data-total-depreciation] td')][2];
    expect(text(box)).toBe('-');
  });

  it('shows a fractional statutory rate with one decimal, and a whole claimed rate with .0', () => {
    render(buildForm());

    expect(cells(row('CATEGORY_HEADER', 1))).toEqual([
      'קבוצה 2 - ציוד',
      '',
      '',
      '',
      '12.5%',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
    const asset = cells(row('ASSET', 1));
    expect(asset[6]).toBe('12.5%');
    expect(asset[7]).toBe('12.5%');
  });

  it('spans the label of heading and total rows over the three parts of column 1', () => {
    render(buildForm());

    const grandTotal = row('GRAND_TOTAL');
    expect(grandTotal.querySelector('td')?.getAttribute('colspan')).toBe('3');
    expect(cells(grandTotal)).toEqual([
      'סה"כ כללי',
      '1,667',
      '12,345',
      '14,012',
      '',
      '',
      '4,275',
      '247',
      '4,522',
      '9,490',
      '',
    ]);
  });

  it('prints what left the books in the year under the grand total, in columns 4, 9 and 10', () => {
    const form = buildForm();
    const label = 'מזה: נכסים שנמכרו או נגרעו במהלך השנה, שאינם ביתרה לסוף השנה';
    render({
      ...form,
      rows: [
        ...form.rows,
        {
          ...emptyRow,
          id: 'd',
          kind: DepreciationForm1342RowKind.Disposed,
          label,
          totalDepreciableCost: 4000,
          totalDepreciation: 1997,
          netValue: 2003,
        },
      ],
    });

    const disposed = bodyRows().at(-1)!;
    expect(disposed.getAttribute('data-kind')).toBe('DISPOSED');
    expect(disposed.previousElementSibling).toBe(row('GRAND_TOTAL'));
    // never at the top of a page, away from the grand total
    expect(disposed.classList.contains('break-before-avoid')).toBe(true);
    expect(row('GRAND_TOTAL').classList.contains('break-before-avoid')).toBe(false);
    expect(disposed.querySelector('td')?.getAttribute('colspan')).toBe('3');
    expect(cells(disposed)).toEqual([label, '', '', '4,000', '', '', '', '', '1,997', '2,003', '']);
  });

  it('shows the total depreciation box under column 7', () => {
    render(buildForm());

    const tr = container.querySelector('[data-total-depreciation]')!;
    const tds = [...tr.querySelectorAll('td')];
    expect(tds.map(td => td.getAttribute('colspan'))).toEqual(['6', '2', '1', '4']);
    expect(tds.map(text)).toEqual(['', 'סה"כ פחת', '4,275', '']);
  });

  it('prints the footer: instructions, notes key, representative and generation line', () => {
    render(buildForm());

    const footer = container.querySelector('[data-footer]')!;
    const instructions = footer.querySelector('[data-instructions]')!;
    expect(text(instructions.querySelector('h2'))).toBe("הנחיות לטור מס'");
    expect([...instructions.querySelectorAll('p')].map(text)).toEqual([
      'טור 1 - הנחיה לטור הראשון',
      'טור 3 - הנחיה לטור השלישי',
      'טור 4 - הנחיה לטור הרביעי',
      'טור 6 - הנחיה לטור השישי',
    ]);
    const notesKey = footer.querySelector('[data-notes-key]')!;
    expect(text(notesKey.querySelector('h2'))).toBe('מפתח הערות');
    expect([...notesKey.querySelectorAll('li')].map(text)).toEqual([
      '* - חישוב לפי יתרה פוחתת',
      'מכ - הנכס נמכר בתאריך ... בתמורה לסך של ...',
      'גר - הנכס נגרע בתאריך ...',
    ]);
    expect(text(footer.querySelector('[data-representative]'))).toBe(
      'שם המייצג לזיהוי בלבד: רו"ח ישראל ישראלי מ.ר. 12345',
    );
    expect(text(footer.querySelector('[data-generated]'))).toBe(
      'הופק בתאריך 29/11/2026 בשעה 14:05 ע"י מערכת אקאונטר',
    );
  });

  it("prefixes each instruction with the model's own label, adding no text of its own", () => {
    const form = buildForm();
    render(
      buildForm({
        footer: {
          ...form.footer,
          instructions: [{ column: 3, label: 'Col. 3', text: 'Explain the changes' }],
        },
      }),
    );

    const instructions = container.querySelector('[data-instructions]')!;
    expect([...instructions.querySelectorAll('p')].map(text)).toEqual([
      'Col. 3 - Explain the changes',
    ]);
  });

  it('leaves a blank representative line to fill in by hand when there is none', () => {
    const form = buildForm();
    render(buildForm({ footer: { ...form.footer, representative: { line: null } } }));

    const representative = container.querySelector('[data-representative]')!;
    expect(text(representative)).toBe('שם המייצג לזיהוי בלבד:');
    expect(representative.querySelector('[data-blank]')).not.toBeNull();
  });
});
