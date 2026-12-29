import { describe, expect, it } from 'vitest';
import { validateStatementsSettings } from '../settings.helper.js';
import { buildStatements, type StatementsInput } from '../statements-builder.helper.js';
import type { ModelRow, StatementsModel } from '../statements-model.helper.js';
import {
  account,
  ACCOUNTS,
  BALANCE_SHEET_NODES,
  ENTRIES,
  ENTRIES_2025,
  input,
  itemOf,
  PROFIT_AND_LOSS_NODES,
  settings,
  sumsOf,
  YEAR,
  type Entry,
} from './statements-fixture.js';

/*
 * The fixture's books, worked out by hand. Balances are shown on their own side.
 *
 *                      end of 2023   end of 2024   end of 2025
 *   bank (debit)          1,300.00      1,150.00      3,450.00
 *   customer (debit)          -         2,000.40      1,001.00
 *   supplier A                -           800.30 Cr     399.70 Dr
 *   supplier B                -           150.00 Dr     850.20 Cr
 *   payroll (credit)          -           300.00        700.00
 *   vat (credit)              -           100.00        350.00
 *   capital (credit)      1,000.00      1,000.00      1,000.00
 *   dividend (debit)          -             -           500.00
 *
 *                             2023          2024          2025
 *   revenue                 500.00      2,000.40      3,000.60
 *   expense                 200.00      1,100.30      1,400.20
 *   tax                       -           100.00        250.00
 *   result                  300.00        800.10      1,350.40
 *
 * Retained earnings: 300.00, then 1,100.10, then 1,100.10 + 1,350.40 - 500.00 = 1,950.50.
 */

/** A row as it prints: label, current year, prior year. */
const printed = (rows: readonly ModelRow[]): [string, string | null, string | null][] =>
  rows.map(row => [row.label, row.current?.text ?? null, row.prior?.text ?? null]);

const rowOf = (rows: readonly ModelRow[], key: string): ModelRow => {
  const row = rows.find(candidate => candidate.key === key);
  if (!row) {
    throw new Error(`Row ${key} is not printed`);
  }
  return row;
};

const checkOf = (model: StatementsModel, key: string) => {
  const check = model.checks.find(candidate => candidate.key === key);
  if (!check) {
    throw new Error(`No check ${key}`);
  }
  return check;
};

const statuses = (model: StatementsModel): Record<string, string> =>
  Object.fromEntries(model.checks.map(check => [check.key, check.status]));

const ALL_PASS = {
  links: 'PASS',
  'all-placed': 'PASS',
  'balance-sheet-equal': 'PASS',
  'retained-earnings': 'PASS',
  'opening-retained-earnings': 'PASS',
  'profit-equals-ledger': 'PASS',
  'note-totals': 'PASS',
  'notes-reviewed': 'PASS',
};

const extra = (year: number, debit: string, credit: string, amount: number): Entry => ({
  year,
  debit,
  credit,
  amount,
});

describe('the fixture', () => {
  it('has settings a save would accept', () => {
    expect(validateStatementsSettings(settings()).errors).toEqual([]);
  });
});

describe('buildStatements: the whole document', () => {
  const model = buildStatements(input());

  it('describes the year, the company and where the figures come from', () => {
    expect(model).toMatchObject({
      version: 1,
      ownerId: 'owner',
      year: YEAR,
      periodEnd: '2025-12-31',
      priorPeriodEnd: '2024-12-31',
      company: { name: 'Example Software Ltd', registrationNumber: '514000009' },
      templates: { balanceSheet: 'Balance sheet', profitAndLoss: 'Profit and loss' },
      hasComparatives: true,
      priorSource: 'books',
      footnotes: [],
      approval: { date: '2026-03-31', signatories: [{ name: 'Dana Example', title: 'דירקטור' }] },
    });
    expect(model.titles).toEqual({
      document: 'דוחות כספיים',
      balanceSheet: 'מאזן',
      profitAndLoss: 'דוח רווח והפסד',
      notes: 'ביאורים לדוחות הכספיים',
      contents: 'תוכן העניינים',
      note: 'ביאור',
      currency: 'ש"ח',
    });
  });

  it('prints the balance sheet with both years', () => {
    expect(printed(model.balanceSheet.rows)).toEqual([
      ['נכסים שוטפים', null, null],
      ['מזומנים', '3,450', '1,150'],
      ['לקוחות', '1,001', '2,000'],
      ['חייבים', '400', '150'],
      ['סה"כ נכסים שוטפים', '4,851', '3,300'],
      ['סה"כ נכסים', '4,851', '3,300'],
      ['התחייבויות שוטפות', null, null],
      ['ספקים', '850', '800'],
      ['זכאים', '1,050', '400'],
      ['סה"כ התחייבויות', '1,900', '1,200'],
      ['הון', null, null],
      ['הון מניות', '1,000', '1,000'],
      ['יתרת עודפים', '1,951', '1,100'],
      ['סה"כ הון', '2,951', '2,100'],
      ['סה"כ התחייבויות והון', '4,851', '3,300'],
    ]);
    expect(model.balanceSheet.rows.map(row => row.kind)).toEqual([
      'heading',
      'item',
      'item',
      'item',
      'subtotal',
      'total',
      'heading',
      'item',
      'item',
      'subtotal',
      'heading',
      'item',
      'item',
      'subtotal',
      'total',
    ]);
  });

  it('keeps the exact amount beside the rounded one', () => {
    expect(rowOf(model.balanceSheet.rows, 'retained').current).toEqual({
      exact: 1950.5,
      shown: 1951,
      text: '1,951',
    });
    expect(rowOf(model.balanceSheet.rows, 'customers').prior).toEqual({
      exact: 2000.4,
      shown: 2000,
      text: '2,000',
    });
  });

  it('prints the profit and loss and the retained earnings movement', () => {
    expect(printed(model.profitAndLoss.rows)).toEqual([
      ['הכנסות', '3,001', '2,000'],
      ['הוצאות', '1,400', '1,100'],
      ['רווח לפני מיסים', '1,600', '900'],
      ['מיסים על הכנסה', '250', '100'],
      ['רווח לתקופה', '1,350', '800'],
    ]);
    expect(model.retainedEarnings?.title).toBe('תנועה ביתרת העודפים');
    expect(printed(model.retainedEarnings!.rows)).toEqual([
      ['יתרה לתחילת השנה', '1,100', '300'],
      ['רווח לשנה', '1,350', '800'],
      // a deduction, and nothing was distributed in 2024
      ['דיבידנד', '(500)', '-'],
      ['יתרה לסוף השנה', '1,951', '1,100'],
    ]);
    expect(model.retainedEarnings!.rows.map(row => row.kind)).toEqual([
      'item',
      'item',
      'item',
      'total',
    ]);
    expect(model.retainedEarnings!.rows[2]!.current?.exact).toBe(-500);
  });

  it('numbers the notes that print and points the items at them', () => {
    expect(model.notes.map(note => [note.number, note.key, note.title])).toEqual([
      [1, 'general', 'כללי'],
      [2, 'debtors', 'חייבים'],
      [3, 'creditors', 'זכאים'],
      // the fixed assets note breaks down an item that is not printed
      [4, 'incomeTax', 'מיסים על הכנסה'],
    ]);
    expect(rowOf(model.balanceSheet.rows, 'debtors').noteNumber).toBe(2);
    expect(rowOf(model.balanceSheet.rows, 'creditors').noteNumber).toBe(3);
    expect(rowOf(model.profitAndLoss.rows, 'incomeTax').noteNumber).toBe(4);
    expect(rowOf(model.balanceSheet.rows, 'cash').noteNumber).toBeNull();
  });

  it('breaks an item down in its note', () => {
    const [breakdown] = model.notes[2]!.blocks;
    if (breakdown?.type !== 'breakdown') {
      throw new Error('Expected a breakdown');
    }
    expect(printed(breakdown.rows)).toEqual([
      ['עובדים', '700', '300'],
      ['מוסדות', '350', '100'],
    ]);
    expect(breakdown.rows.every(row => row.kind === 'noteRow')).toBe(true);
    expect(breakdown.total).toMatchObject({ key: 'creditors', kind: 'total', label: 'סה"כ' });
    expect(printed([breakdown.total])).toEqual([['סה"כ', '1,050', '400']]);
  });

  it('fills the variables of the texts and splits them into paragraphs', () => {
    expect(model.notes[0]!.blocks).toEqual([
      {
        type: 'text',
        paragraphs: [
          'Example Software Ltd נוסדה בשנת 2023.',
          'הדוחות ליום 31 בדצמבר 2025 אושרו ביום 31 במרץ 2026.\nמספרי ההשוואה הם ליום 31 בדצמבר 2024 (2024).',
        ],
      },
    ]);
    expect(model.notes[3]!.blocks).toEqual([
      { type: 'text', paragraphs: ['שיעור המס בשנת 2025 הוא 23%.'] },
      {
        type: 'table',
        columns: ['שנה', 'שיעור'],
        rows: [['2025', '23%']],
        totalRow: false,
        headerGroups: [],
      },
    ]);
    expect(model.auditorReport).toEqual({
      title: 'דוח רואה החשבון המבקר',
      paragraphs: ['ביקרנו את הדוחות הכספיים של Example Software Ltd לשנת 2025.'],
      signerName: 'Example & Co',
      signerTitle: 'רואי חשבון',
      date: '2026-03-31',
      signatureLine: false,
    });
  });

  it('lists the sections that print', () => {
    expect(model.contents).toEqual([
      { key: 'auditorReport', title: 'דוח רואה החשבון המבקר' },
      { key: 'balanceSheet', title: 'מאזן' },
      { key: 'profitAndLoss', title: 'דוח רווח והפסד' },
      { key: 'notes', title: 'ביאורים לדוחות הכספיים' },
    ]);
  });

  it('passes every check, and reports where the rounded figures do not add up', () => {
    // the prior year is computed from the books, which `statements-prior-year.helper.test.ts` covers
    expect(statuses(model)).toEqual({ ...ALL_PASS, 'prior-year': 'FAIL', 'shown-sums': 'INFO' });
    expect(model.checks.map(check => check.key)).toEqual([
      'links',
      'all-placed',
      'balance-sheet-equal',
      'retained-earnings',
      'opening-retained-earnings',
      'profit-equals-ledger',
      'note-totals',
      'prior-year',
      'notes-reviewed',
      'shown-sums',
    ]);
    for (const check of model.checks.filter(({ key }) => key !== 'shown-sums')) {
      expect(check.details).toEqual([]);
    }
    // 3,001 - 1,400 = 1,601, and 1,600.40 prints as 1,600;
    // 1,100 + 1,350 - 500 = 1,950, and 1,950.50 prints as 1,951
    expect(checkOf(model, 'shown-sums').details).toEqual([
      '"רווח לפני מיסים" in 2025: the printed rows add up to 1,601 and the printed figure is 1,600, a difference of 1.',
      '"יתרה לסוף השנה" in 2025: the printed rows add up to 1,950 and the printed figure is 1,951, a difference of 1.',
    ]);
  });

  it('is the same document for the same input', () => {
    expect(buildStatements(input())).toEqual(model);
  });
});

describe('buildStatements: claims', () => {
  it('gives an account to the row linked nearest above it', () => {
    // creditors is linked to the heading above the two its note rows are linked to
    const nodes = [...BALANCE_SHEET_NODES, account('accrued', 'bs-creditors')];
    const model = buildStatements(
      input({
        templates: {
          balanceSheet: { name: 'Balance sheet', nodes },
          profitAndLoss: { name: 'Profit and loss', nodes: PROFIT_AND_LOSS_NODES },
        },
        sums: sumsOf([...ENTRIES, extra(2025, 'expense', 'accrued', 60)]),
        accounts: new Map([...ACCOUNTS, ['accrued', { name: 'Accrued expenses', sortCode: 540 }]]),
      }),
    );
    const [breakdown] = model.notes[2]!.blocks;
    if (breakdown?.type !== 'breakdown') {
      throw new Error('Expected a breakdown');
    }
    // the note rows keep the accounts under their own headings; the item takes the one left
    expect(printed(breakdown.rows)).toEqual([
      ['עובדים', '700', '300'],
      ['מוסדות', '350', '100'],
    ]);
    expect(rowOf(model.balanceSheet.rows, 'creditors').current?.exact).toBe(1110);
    expect(checkOf(model, 'links').status).toBe('PASS');
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
    // and the breakdown no longer adds up to its item
    expect(checkOf(model, 'note-totals')).toEqual({
      key: 'note-totals',
      status: 'FAIL',
      message:
        'Some note breakdowns do not add up to their item, because accounts of the item sit under none of its note rows.',
      details: [
        '"Accrued expenses" (60.00 in 2025) is counted in "זכאים" and in none of its note rows.',
      ],
    });
  });

  it('reports an account that two rows claim, and counts it once', () => {
    const changed = settings();
    itemOf(changed, 'balanceSheet', 'customers').nodeIds = ['bs-customers', 'bs-cash'];
    const model = buildStatements(input({ settings: changed }));
    expect(checkOf(model, 'links')).toEqual({
      key: 'links',
      status: 'FAIL',
      message:
        "Some links between the statements' rows and the dynamic report templates are broken.",
      details: ['The account "Account bank" is claimed by more than one row: "מזומנים", "לקוחות".'],
    });
    // the first row keeps it, so the balance sheet still balances
    expect(rowOf(model.balanceSheet.rows, 'cash').current?.text).toBe('3,450');
    expect(rowOf(model.balanceSheet.rows, 'customers').current?.text).toBe('1,001');
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
  });

  it('reads a row linked to an account itself', () => {
    const changed = settings();
    itemOf(changed, 'balanceSheet', 'cash').nodeIds = ['bank'];
    const model = buildStatements(input({ settings: changed }));
    expect(rowOf(model.balanceSheet.rows, 'cash').current?.text).toBe('3,450');
    expect(statuses(model)).toMatchObject(ALL_PASS);
  });

  it('reads templates with numeric ids, and with the legacy root 0', () => {
    const ids = new Map<string, number>();
    const numbered = (nodes: typeof BALANCE_SHEET_NODES) =>
      nodes.map(node => {
        const id = node.droppable ? ids.size + 1 : node.id;
        if (node.droppable) {
          ids.set(String(node.id), id as number);
        }
        return { ...node, id, parent: node.parent === 'report' ? 0 : ids.get(String(node.parent))! };
      });
    const balanceSheet = numbered(BALANCE_SHEET_NODES);
    const profitAndLoss = numbered(PROFIT_AND_LOSS_NODES);
    expect(balanceSheet[1]).toMatchObject({ id: 2, parent: 1 });
    expect(balanceSheet[0]).toMatchObject({ id: 1, parent: 0 });

    // the settings keep node ids as text
    const changed = settings();
    const relink = (nodeIds: string[]) => nodeIds.map(nodeId => String(ids.get(nodeId)));
    for (const rows of Object.values(changed.statements)) {
      for (const row of rows) {
        if (row.kind === 'item') {
          row.nodeIds = relink(row.nodeIds);
          row.noteRows?.forEach(noteRow => (noteRow.nodeIds = relink(noteRow.nodeIds)));
        }
      }
    }
    changed.retainedEarnings!.dividendNodeIds = relink(changed.retainedEarnings!.dividendNodeIds);

    const model = buildStatements(
      input({
        settings: changed,
        templates: {
          balanceSheet: { name: 'Balance sheet', nodes: balanceSheet },
          profitAndLoss: { name: 'Profit and loss', nodes: profitAndLoss },
        },
      }),
    );
    const base = buildStatements(input());
    expect(model.balanceSheet).toEqual(base.balanceSheet);
    expect(model.profitAndLoss).toEqual(base.profitAndLoss);
    expect(model.retainedEarnings).toEqual(base.retainedEarnings);
    expect(model.checks).toEqual(base.checks);
  });
});

describe('buildStatements: amounts', () => {
  it('moves an account of the other sign, in each year on its own', () => {
    const model = buildStatements(input());
    const [breakdown] = model.notes[1]!.blocks;
    if (breakdown?.type !== 'breakdown') {
      throw new Error('Expected a breakdown');
    }
    // 2025: supplier A was paid 399.70 ahead; 2024: supplier B, 150.00
    expect(printed(breakdown.rows)).toEqual([['מקדמות לספקים', '400', '150']]);
    expect(breakdown.rows[0]!.current?.exact).toBe(399.7);
    // and the suppliers item holds only the one that is owed in each year
    expect(rowOf(model.balanceSheet.rows, 'suppliers')).toMatchObject({
      current: { exact: 850.2 },
      prior: { exact: 800.3 },
    });
  });

  it('nets the accounts of a row that names no row for the other sign', () => {
    const changed = settings();
    delete itemOf(changed, 'balanceSheet', 'suppliers').splitBySignTo;
    const model = buildStatements(input({ settings: changed }));
    // 850.20 - 399.70, and 800.30 - 150.00
    expect(rowOf(model.balanceSheet.rows, 'suppliers')).toMatchObject({
      current: { exact: 450.5, text: '451' },
      prior: { exact: 650.3, text: '650' },
    });
    expect(model.balanceSheet.rows.some(row => row.key === 'debtors')).toBe(false);
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
  });

  it('adds up subtotals and totals from their terms, with their signs', () => {
    const model = buildStatements(input());
    expect(rowOf(model.profitAndLoss.rows, 'beforeTax').current?.exact).toBe(1600.4);
    expect(rowOf(model.profitAndLoss.rows, 'netProfit').current?.exact).toBe(1350.4);
    expect(rowOf(model.balanceSheet.rows, 'totalAssets').current?.exact).toBe(4850.7);
    expect(rowOf(model.balanceSheet.rows, 'totalLiabilitiesAndEquity').current?.exact).toBe(4850.7);
  });

  it('rounds each figure on its own, half away from zero', () => {
    const model = buildStatements(
      input({
        sums: sumsOf([
          extra(2025, 'bank', 'revenue', 100.5),
          extra(2025, 'customer', 'revenue', 200.5),
          extra(2025, 'expense', 'payroll', 0.5),
        ]),
      }),
    );
    expect(printed(model.balanceSheet.rows.filter(row => row.kind !== 'heading'))).toEqual([
      ['מזומנים', '101', null],
      ['לקוחות', '201', null],
      // 301.00 exactly, though its rows print 101 and 201
      ['סה"כ נכסים שוטפים', '301', null],
      ['סה"כ נכסים', '301', null],
      ['זכאים', '1', null],
      ['סה"כ התחייבויות', '1', null],
      ['הון מניות', '-', null],
      ['יתרת עודפים', '301', null],
      ['סה"כ הון', '301', null],
      ['סה"כ התחייבויות והון', '301', null],
    ]);
    expect(rowOf(model.balanceSheet.rows, 'retained').current?.exact).toBe(300.5);
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
    expect(checkOf(model, 'shown-sums')).toEqual({
      key: 'shown-sums',
      status: 'INFO',
      message:
        'Some printed figures do not add up to their printed total, because each figure is rounded on its own.',
      details: [
        '"סה"כ נכסים שוטפים" in 2025: the printed rows add up to 302 and the printed figure is 301, a difference of 1.',
        '"סה"כ התחייבויות והון" in 2025: the printed rows add up to 302 and the printed figure is 301, a difference of 1.',
        // 301 less expenses of 0.50, which print as 1; 300.50 prints as 301
        '"רווח לפני מיסים" in 2025: the printed rows add up to 300 and the printed figure is 301, a difference of 1.',
      ],
    });
  });

  it('passes the rounding check when every sum adds up', () => {
    const model = buildStatements(
      input({ sums: sumsOf([extra(2025, 'bank', 'revenue', 100), extra(2025, 'tax', 'vat', 20)]) }),
    );
    expect(checkOf(model, 'shown-sums')).toEqual({
      key: 'shown-sums',
      status: 'PASS',
      message: 'Every printed total equals the sum of its printed rows.',
      details: [],
    });
  });
});

describe('buildStatements: what is left out', () => {
  it('leaves out an item with no figure in either year, its heading and its subtotal', () => {
    const { rows } = buildStatements(input()).balanceSheet;
    const keys = rows.map(row => row.key);
    expect(keys).not.toContain('fixedAssets');
    expect(keys).not.toContain('fixedAssetsHeading');
    expect(keys).not.toContain('nonCurrentAssets');
    // a total always prints
    expect(keys).toContain('totalAssets');
  });

  it('prints a dash for a year with no figure beside a year that has one', () => {
    // nothing was owed to the employees at the end of 2024
    const model = buildStatements(
      input({
        sums: sumsOf(ENTRIES.filter(({ year, credit }) => !(year === 2024 && credit === 'payroll'))),
      }),
    );
    const [breakdown] = model.notes[2]!.blocks;
    if (breakdown?.type !== 'breakdown') {
      throw new Error('Expected a breakdown');
    }
    expect(printed(breakdown.rows)).toEqual([
      ['עובדים', '400', '-'],
      ['מוסדות', '350', '100'],
    ]);
    expect(breakdown.rows[0]!.prior).toEqual({ exact: 0, shown: 0, text: '-' });
  });

  it('prints a figure on the other side of its row in brackets, with no minus sign', () => {
    // a customer paid 2,000 too much: 1,001.00 owed becomes 999.00 owing
    const model = buildStatements(
      input({ sums: sumsOf([...ENTRIES, extra(2025, 'bank', 'customer', 2000)]) }),
    );
    expect(rowOf(model.balanceSheet.rows, 'customers')).toMatchObject({
      label: 'לקוחות',
      current: { exact: -999, shown: -999, text: '(999)' },
      prior: { text: '2,000' },
    });
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
  });

  it('prints an item marked alwaysShow at zero, and leaves the dividend row out with it', () => {
    // only a sale: no capital, no dividend
    const model = buildStatements(input({ sums: sumsOf([extra(2025, 'bank', 'revenue', 80)]) }));
    expect(printed([rowOf(model.balanceSheet.rows, 'capital')])).toEqual([['הון מניות', '-', null]]);
    expect(printed(model.retainedEarnings!.rows)).toEqual([
      ['יתרה לתחילת השנה', '-', null],
      ['רווח לשנה', '80', null],
      ['יתרה לסוף השנה', '80', null],
    ]);
  });

  it('leaves out a heading with nothing under it before the next heading or sum', () => {
    // no liabilities at all: the heading goes, its subtotal stays out too
    const model = buildStatements(input({ sums: sumsOf([extra(2025, 'bank', 'capital', 900)]) }));
    expect(printed(model.balanceSheet.rows)).toEqual([
      ['נכסים שוטפים', null, null],
      ['מזומנים', '900', null],
      ['סה"כ נכסים שוטפים', '900', null],
      ['סה"כ נכסים', '900', null],
      ['הון', null, null],
      ['הון מניות', '900', null],
      ['סה"כ הון', '900', null],
      ['סה"כ התחייבויות והון', '900', null],
    ]);
  });

  it('leaves out a note that only breaks down items that are left out, and renumbers', () => {
    // no supplier is paid ahead in either year: no debtors, so no debtors note
    const entries = ENTRIES.filter(
      ({ debit }) => debit !== 'supplierA' && debit !== 'supplierB',
    );
    const model = buildStatements(input({ sums: sumsOf(entries) }));
    expect(model.balanceSheet.rows.some(row => row.key === 'debtors')).toBe(false);
    expect(model.notes.map(note => [note.number, note.key])).toEqual([
      [1, 'general'],
      [2, 'creditors'],
      [3, 'incomeTax'],
    ]);
    expect(rowOf(model.balanceSheet.rows, 'creditors').noteNumber).toBe(2);
    expect(rowOf(model.profitAndLoss.rows, 'incomeTax').noteNumber).toBe(3);
  });

  it('keeps a note with a text, without the breakdown of an item that is left out', () => {
    const changed = settings();
    changed.notes[3]!.blocks.unshift({ type: 'text', body: 'לחברה אין רכוש קבוע.' });
    const model = buildStatements(input({ settings: changed }));
    expect(model.notes.map(note => [note.number, note.key])).toEqual([
      [1, 'general'],
      [2, 'debtors'],
      [3, 'creditors'],
      [4, 'fixedAssets'],
      [5, 'incomeTax'],
    ]);
    expect(model.notes[3]!.blocks).toEqual([{ type: 'text', paragraphs: ['לחברה אין רכוש קבוע.'] }]);
    expect(rowOf(model.profitAndLoss.rows, 'incomeTax').noteNumber).toBe(5);
  });

  it('leaves the auditor report and the notes out of the contents when there are none', () => {
    const changed = settings();
    changed.auditorReport.body = '  \n ';
    changed.notes = [];
    for (const rows of Object.values(changed.statements)) {
      for (const row of rows) {
        if (row.kind === 'item') {
          delete row.noteKey;
        }
      }
    }
    const model = buildStatements(input({ settings: changed }));
    expect(model.auditorReport).toBeNull();
    expect(model.notes).toEqual([]);
    expect(model.contents.map(section => section.key)).toEqual(['balanceSheet', 'profitAndLoss']);
    expect(rowOf(model.balanceSheet.rows, 'creditors').noteNumber).toBeNull();
  });
});

describe('buildStatements: a loss', () => {
  // 5,000 more of expenses in 2025: the result is 1,350.40 - 5,000 = -3,649.60,
  // and retained earnings 1,950.50 - 5,000 = -3,049.50
  const model = buildStatements(
    input({ sums: sumsOf([...ENTRIES, extra(2025, 'expense', 'supplierB', 5000)]) }),
  );

  it('prints the loss in brackets, under the label for a negative amount', () => {
    expect(printed(model.profitAndLoss.rows)).toEqual([
      ['הכנסות', '3,001', '2,000'],
      ['הוצאות', '6,400', '1,100'],
      // the current year decides the label; the prior year was a profit
      ['הפסד לפני מיסים', '(3,400)', '900'],
      ['מיסים על הכנסה', '250', '100'],
      ['הפסד לתקופה', '(3,650)', '800'],
    ]);
    expect(rowOf(model.profitAndLoss.rows, 'netProfit').current).toEqual({
      exact: -3649.6,
      shown: -3650,
      text: '(3,650)',
    });
  });

  it('carries the loss to retained earnings', () => {
    expect(printed([rowOf(model.balanceSheet.rows, 'retained')])).toEqual([
      // -3,049.50 rounds away from zero
      ['יתרת הפסד', '(3,050)', '1,100'],
    ]);
    expect(printed(model.retainedEarnings!.rows)).toEqual([
      ['יתרה לתחילת השנה', '1,100', '300'],
      ['הפסד לשנה', '(3,650)', '800'],
      ['דיבידנד', '(500)', '-'],
      ['יתרה לסוף השנה', '(3,050)', '1,100'],
    ]);
    expect(statuses(model)).toMatchObject(ALL_PASS);
  });

  it('keeps the positive label when only the prior year was a loss', () => {
    const priorLoss = buildStatements(
      input({ sums: sumsOf([...ENTRIES, extra(2024, 'expense', 'supplierA', 3000)]) }),
    );
    expect(printed([rowOf(priorLoss.profitAndLoss.rows, 'netProfit')])).toEqual([
      // 800.10 - 3,000 in 2024
      ['רווח לתקופה', '1,350', '(2,200)'],
    ]);
    expect(printed([rowOf(priorLoss.retainedEarnings!.rows, 'retainedEarningsMovement.profit')])).toEqual([
      ['רווח לשנה', '1,350', '(2,200)'],
    ]);
  });
});

describe('buildStatements: the prior year', () => {
  it('has no comparatives in the first year of the books', () => {
    const model = buildStatements(input({ sums: sumsOf(ENTRIES_2025) }));
    expect(model.hasComparatives).toBe(false);
    expect(model.priorSource).toBe('none');
    const rows = [
      ...model.balanceSheet.rows,
      ...model.profitAndLoss.rows,
      ...model.retainedEarnings!.rows,
      ...model.notes.flatMap(note =>
        note.blocks.flatMap(block =>
          block.type === 'breakdown' ? [...block.rows, block.total] : [],
        ),
      ),
    ];
    expect(rows.length).toBeGreaterThan(20);
    expect(rows.every(row => row.prior === null)).toBe(true);
    // the movement opens at nothing
    expect(printed(model.retainedEarnings!.rows)[0]).toEqual(['יתרה לתחילת השנה', '-', null]);
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
    expect(checkOf(model, 'retained-earnings').status).toBe('PASS');
  });

  it('has none when the settings turn the comparatives off, and still opens from the prior year', () => {
    const changed = settings();
    changed.comparatives = 'none';
    const model = buildStatements(input({ settings: changed }));
    expect(model.hasComparatives).toBe(false);
    expect(model.priorSource).toBe('none');
    expect(printed(model.retainedEarnings!.rows)).toEqual([
      ['יתרה לתחילת השנה', '1,100', null],
      ['רווח לשנה', '1,350', null],
      ['דיבידנד', '(500)', null],
      ['יתרה לסוף השנה', '1,951', null],
    ]);
    // a year that is not printed is not checked: the customers of 2024 alone would not fail it
    expect(statuses(model)).toMatchObject(ALL_PASS);
  });

  it('rolls the prior year from the year before it', () => {
    const model = buildStatements(input());
    // opening 300.00 (the result of 2023), profit 800.10, closing 1,100.10
    expect(model.retainedEarnings!.rows.map(row => row.prior?.exact)).toEqual([
      300, 800.1, 0, 1100.1,
    ]);
  });

  it('counts a dividend of the prior year in the prior year only', () => {
    const model = buildStatements(
      input({ sums: sumsOf([...ENTRIES, extra(2024, 'dividend', 'bank', 40)]) }),
    );
    expect(printed(model.retainedEarnings!.rows)).toEqual([
      ['יתרה לתחילת השנה', '1,060', '300'],
      ['רווח לשנה', '1,350', '800'],
      ['דיבידנד', '(500)', '(40)'],
      ['יתרה לסוף השנה', '1,911', '1,060'],
    ]);
    expect(checkOf(model, 'retained-earnings').status).toBe('PASS');
  });
});

describe('buildStatements: the checks that fail', () => {
  it('links: a node that is not in the template, for a row and for the dividend', () => {
    const changed = settings();
    itemOf(changed, 'balanceSheet', 'cash').nodeIds = ['bs-cash', 'gone'];
    itemOf(changed, 'profitAndLoss', 'revenues').noteRows = [
      { key: 'revenues.export', label: 'יצוא', nodeIds: ['pl-export'] },
    ];
    changed.retainedEarnings!.dividendNodeIds = ['bs-dividends', 'bs-old-dividends'];
    const model = buildStatements(input({ settings: changed }));
    expect(checkOf(model, 'links')).toMatchObject({
      status: 'FAIL',
      details: [
        'The row "מזומנים" is linked to the node "gone", which is not in the template "Balance sheet".',
        'The row "יצוא" is linked to the node "pl-export", which is not in the template "Profit and loss".',
        'The dividend of the retained earnings movement is linked to the node "bs-old-dividends", which is not in the template "Balance sheet".',
      ],
    });
    // the links that do exist still count
    expect(rowOf(model.balanceSheet.rows, 'cash').current?.text).toBe('3,450');
  });

  it('a statement with no template has rows without figures, and nothing is checked on it', () => {
    const model = buildStatements(
      input({
        templates: {
          balanceSheet: null,
          profitAndLoss: { name: 'Profit and loss', nodes: PROFIT_AND_LOSS_NODES },
        },
      }),
    );
    expect(model.templates).toEqual({ balanceSheet: null, profitAndLoss: 'Profit and loss' });
    // every row prints, with no figure
    expect(model.balanceSheet.rows).toHaveLength(settings().statements.balanceSheet.length);
    expect(model.balanceSheet.rows.every(row => row.current === null && row.prior === null)).toBe(
      true,
    );
    expect(printed(model.profitAndLoss.rows)[4]).toEqual(['רווח לתקופה', '1,350', '800']);
    expect(printed(model.retainedEarnings!.rows)).toEqual([
      ['יתרה לתחילת השנה', null, null],
      ['רווח לשנה', '1,350', '800'],
      ['דיבידנד', null, null],
      ['יתרה לסוף השנה', null, null],
    ]);
    expect(checkOf(model, 'links')).toMatchObject({
      status: 'FAIL',
      details: ['The balance sheet has no dynamic report template.'],
    });
    const notChecked =
      'This could not be checked, because the balance sheet or the profit and loss statement has no dynamic report template.';
    expect(checkOf(model, 'balance-sheet-equal')).toMatchObject({
      status: 'FAIL',
      message: notChecked,
    });
    expect(checkOf(model, 'retained-earnings')).toMatchObject({
      status: 'FAIL',
      message: notChecked,
    });
    expect(checkOf(model, 'profit-equals-ledger').status).toBe('PASS');

    const neither = buildStatements(input({ templates: { balanceSheet: null, profitAndLoss: null } }));
    expect(checkOf(neither, 'links').details).toEqual([
      'The balance sheet has no dynamic report template.',
      'The profit and loss statement has no dynamic report template.',
    ]);
    expect(checkOf(neither, 'profit-equals-ledger')).toMatchObject({
      status: 'FAIL',
      message: notChecked,
    });
  });

  it('all-placed and balance-sheet-equal: accounts under no row, each kind listed apart', () => {
    const changed = settings();
    // nobody linked the customers heading
    itemOf(changed, 'balanceSheet', 'customers').nodeIds = [];
    const model = buildStatements(
      input({
        settings: changed,
        // a loan that no template knows
        sums: sumsOf([...ENTRIES, extra(2025, 'bank', 'loan', 700)]),
        accounts: new Map([...ACCOUNTS, ['loan', { name: 'Bank loan', sortCode: 550 }]]),
      }),
    );
    expect(checkOf(model, 'all-placed')).toEqual({
      key: 'all-placed',
      status: 'FAIL',
      message:
        'Some accounts with a balance sit under no row of their statement, so the statements leave them out.',
      details: [
        '"Bank loan" has a balance of -700.00 at the end of 2025 and is not in the balance sheet template.',
        // once for each year in which it has a balance, the current year first
        '"Account customer" has a balance of 1,001.00 at the end of 2025 and sits in the balance sheet template under no linked row.',
        '"Account customer" has a balance of 2,000.40 at the end of 2024 and sits in the balance sheet template under no linked row.',
      ],
    });
    // assets: 4,850.70 + 700.00 - 1,001.00
    expect(checkOf(model, 'balance-sheet-equal')).toEqual({
      key: 'balance-sheet-equal',
      status: 'FAIL',
      message:
        'The balance sheet does not balance: its debit side and its credit side differ by 301.00 in 2025.',
      details: [
        'In 2025 the debit side items of the balance sheet add up to 4,549.70 and the credit side items to 4,850.70, a difference of 301.00.',
        'In 2024 the debit side items of the balance sheet add up to 1,300.00 and the credit side items to 3,300.40, a difference of 2,000.40.',
      ],
    });
  });

  it('all-placed: an account that only had a balance in the prior year is named with that year', () => {
    const model = buildStatements(
      input({
        sums: sumsOf([
          ...ENTRIES,
          extra(2024, 'bank', 'loan', 700),
          extra(2025, 'loan', 'bank', 700),
        ]),
        accounts: new Map([...ACCOUNTS, ['loan', { name: 'Bank loan', sortCode: 550 }]]),
      }),
    );
    expect(checkOf(model, 'all-placed').details).toEqual([
      '"Bank loan" has a balance of -700.00 at the end of 2024 and is not in the balance sheet template.',
    ]);
    expect(checkOf(model, 'balance-sheet-equal').details).toEqual([
      'In 2024 the debit side items of the balance sheet add up to 4,000.40 and the credit side items to 3,300.40, a difference of 700.00.',
    ]);
  });

  it('all-placed: a profit and loss account under no row of the profit and loss', () => {
    const changed = settings();
    itemOf(changed, 'profitAndLoss', 'incomeTax').nodeIds = [];
    const model = buildStatements(input({ settings: changed }));
    expect(checkOf(model, 'all-placed').details).toEqual([
      '"Account tax" has a movement of 250.00 in 2025 and sits in the profit and loss template under no linked row.',
      '"Account tax" has a movement of 100.00 in 2024 and sits in the profit and loss template under no linked row.',
    ]);
    // the result is before tax now, so it differs from the ledger and from the balance sheet
    expect(checkOf(model, 'profit-equals-ledger')).toEqual({
      key: 'profit-equals-ledger',
      status: 'FAIL',
      message:
        'The result of 2025 is 1,600.40 in the statements, and the profit and loss accounts of the ledger add up to 1,350.40, a difference of 250.00.',
      details: [
        '"Account tax" has a profit and loss sort code and a movement of 250.00, and sits under no row of the profit and loss statement.',
      ],
    });
    expect(checkOf(model, 'retained-earnings')).toEqual({
      key: 'retained-earnings',
      status: 'FAIL',
      message:
        'The retained earnings movement does not end at the retained earnings of the balance sheet: they differ by 250.00 in 2025.',
      details: [
        'In 2025 the opening balance is 1,100.10, the result 1,600.40 and the dividend 500.00, which gives 2,200.50; the balance sheet has 1,950.50.',
        'In 2024 the opening balance is 300.00, the result 900.10 and the dividend 0.00, which gives 1,200.10; the balance sheet has 1,100.10.',
      ],
    });
  });

  it('all-placed: a profit and loss account that the profit and loss template does not have', () => {
    const model = buildStatements(
      input({
        // a new expense account that nobody put in the templates, used in both years
        sums: sumsOf([
          ...ENTRIES,
          extra(2024, 'fines', 'bank', 40),
          extra(2025, 'fines', 'bank', 120.5),
          // a balance sheet account outside the templates is not a profit and loss one
          extra(2025, 'bank', 'loan', 700),
        ]),
        accounts: new Map([
          ...ACCOUNTS,
          ['fines', { name: 'Fines', sortCode: 950 }],
          ['loan', { name: 'Bank loan', sortCode: 550 }],
        ]),
      }),
    );
    expect(checkOf(model, 'all-placed')).toMatchObject({
      status: 'FAIL',
      details: [
        '"Bank loan" has a balance of -700.00 at the end of 2025 and is not in the balance sheet template.',
        '"Fines" has a balance of 160.50 at the end of 2025 and is not in the balance sheet template.',
        '"Fines" has a balance of 40.00 at the end of 2024 and is not in the balance sheet template.',
        '"Fines" has a profit and loss sort code and a movement of 120.50 in 2025, and is not in the profit and loss template.',
        '"Fines" has a profit and loss sort code and a movement of 40.00 in 2024, and is not in the profit and loss template.',
      ],
    });
  });

  it('all-placed: such an account of the prior year alone is named with that year', () => {
    const model = buildStatements(
      input({
        sums: sumsOf([...ENTRIES, extra(2024, 'fines', 'bank', 40)]),
        accounts: new Map([...ACCOUNTS, ['fines', { name: 'Fines', sortCode: 950 }]]),
      }),
    );
    expect(checkOf(model, 'all-placed').details).toContain(
      '"Fines" has a profit and loss sort code and a movement of 40.00 in 2024, and is not in the profit and loss template.',
    );
  });

  it('profit-equals-ledger: an account of another kind under a profit and loss row', () => {
    const nodes = [...PROFIT_AND_LOSS_NODES, account('vat', 'pl-expenses')];
    const model = buildStatements(
      input({
        templates: {
          balanceSheet: { name: 'Balance sheet', nodes: BALANCE_SHEET_NODES },
          profitAndLoss: { name: 'Profit and loss', nodes },
        },
      }),
    );
    expect(checkOf(model, 'profit-equals-ledger')).toMatchObject({
      status: 'FAIL',
      details: [
        '"Account vat" sits under a row of the profit and loss statement with a movement of -250.00, and its sort code is not a profit and loss one.',
      ],
    });
  });

  it('retained-earnings: a dividend that the movement does not know', () => {
    const changed = settings();
    changed.retainedEarnings!.dividendNodeIds = [];
    const model = buildStatements(input({ settings: changed }));
    expect(checkOf(model, 'retained-earnings')).toMatchObject({
      status: 'FAIL',
      message:
        'The retained earnings movement does not end at the retained earnings of the balance sheet: they differ by 500.00 in 2025.',
    });
    expect(model.retainedEarnings!.rows.map(row => row.key)).toEqual([
      'retainedEarningsMovement.opening',
      'retainedEarningsMovement.profit',
      'retainedEarningsMovement.closing',
    ]);
  });

  it('retained-earnings and profit-equals-ledger without a retained earnings movement', () => {
    const changed = settings();
    changed.retainedEarnings = null;
    const model = buildStatements(input({ settings: changed }));
    expect(model.retainedEarnings).toBeNull();
    expect(checkOf(model, 'retained-earnings')).toEqual({
      key: 'retained-earnings',
      status: 'INFO',
      message:
        'The settings have no retained earnings movement, so it is not checked against the balance sheet.',
      details: [],
    });
    // the last total of the profit and loss stands for the result
    expect(checkOf(model, 'profit-equals-ledger').status).toBe('PASS');

    changed.statements.profitAndLoss = changed.statements.profitAndLoss.filter(
      row => row.kind !== 'total',
    );
    expect(checkOf(buildStatements(input({ settings: changed })), 'profit-equals-ledger')).toEqual({
      key: 'profit-equals-ledger',
      status: 'INFO',
      message:
        "The profit and loss statement has no total row, so the year's result is not checked against the ledger.",
      details: [],
    });
  });

  it('notes-reviewed: everything that keeps the texts from printing', () => {
    const changed = settings();
    changed.notes[0]!.reviewed = false;
    changed.notes[0]!.blocks.push({ type: 'text', body: ' \n\n ' });
    changed.notes[4]!.blocks = [{ type: 'text', body: 'ראה {{appendix}} ו-{{ year }}.' }];
    // not printed, so not asked for
    changed.notes[3]!.reviewed = false;
    changed.approval = { date: null, signatories: [{ name: ' ', title: 'דירקטור' }] };
    changed.auditorReport.body = 'נחתם ביום {{approvalDate}}.';
    const model = buildStatements(input({ settings: changed }));
    expect(checkOf(model, 'notes-reviewed')).toEqual({
      key: 'notes-reviewed',
      status: 'FAIL',
      message: 'Some notes and texts of the statements are not ready to print.',
      details: [
        'The note "כללי" is not marked as reviewed.',
        'The note "כללי" uses {{approvalDate}}, which has no value.',
        'The note "כללי" has a text with nothing in it.',
        'The note "מיסים על הכנסה" uses {{appendix}}, which has no value.',
        "The auditor's report uses {{approvalDate}}, which has no value.",
        'The date the statements were approved on is missing.',
        'Nobody is set to sign the statements.',
      ],
    });
    // what has no value stays as it was written; the rest is filled
    expect(model.notes[3]!.blocks).toEqual([
      { type: 'text', paragraphs: ['ראה {{appendix}} ו-2025.'] },
    ]);
    expect(model.auditorReport?.paragraphs).toEqual(['נחתם ביום {{approvalDate}}.']);
    expect(model.notes[0]!.blocks[1]).toEqual({ type: 'text', paragraphs: [] });
  });
});

describe('buildStatements: the company', () => {
  it('prints the name the settings give over the registered one', () => {
    const changed = settings();
    changed.company.nameOverride = ' אקזמפל תוכנה בע"מ ';
    const model = buildStatements(input({ settings: changed }));
    expect(model.company.name).toBe('אקזמפל תוכנה בע"מ');
    const [text] = model.notes[0]!.blocks;
    expect(text).toMatchObject({ paragraphs: [expect.stringMatching(/^אקזמפל תוכנה בע"מ נוסדה/), expect.any(String)] });
  });

  it('names another currency by its code', () => {
    expect(buildStatements(input({ currency: 'USD' })).titles.currency).toBe('USD');
    expect(buildStatements(input({ currency: 'ILS' })).titles.currency).toBe('ש"ח');
  });
});

describe('buildStatements: sums that reach it as floating point', () => {
  it('prints whole agorot', () => {
    // 0.1 + 0.2 and friends: what a sum of floats looks like
    const sums: StatementsInput['sums'] = {
      beforePriorYear: {},
      priorYear: {},
      year: { bank: -(0.1 + 0.2), revenue: 0.1 + 0.2, customer: -(1.1 + 2.2), capital: 1.1 + 2.2 },
    };
    const model = buildStatements(input({ sums }));
    expect(rowOf(model.balanceSheet.rows, 'totalAssets').current?.exact).toBe(3.6);
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
  });
});
