import type { DynamicReportNodeType } from '../../../reports/helpers/dynamic-report.helper.js';
import type {
  StatementItemRow,
  StatementNoteRow,
  StatementRow,
  StatementsSettings,
  StatementSumRow,
} from '../settings.helper.js';
import type { AccountSums, StatementsInput } from '../statements-builder.helper.js';

/**
 * A made-up company small enough to check by hand, for the tests of the statements builder: eleven
 * accounts, two templates, and journal entries of three years. The figures are worked out in the
 * comments of `statements-builder.helper.test.ts`.
 */

export const YEAR = 2025;

type Node = DynamicReportNodeType;

export const heading = (id: string | number, parent: string | number, text = String(id)): Node => ({
  id,
  parent,
  text,
  droppable: true,
  data: { nodeType: 'synthetic-branch', isOpen: true },
});

export const account = (id: string, parent: string | number): Node => ({
  id,
  parent,
  text: id,
  droppable: false,
  data: { nodeType: 'financial-entity', isOpen: false },
});

/** Profit and loss accounts sit under retained earnings: the books have no closing entries. */
export const BALANCE_SHEET_NODES: Node[] = [
  heading('bs-assets', 'report'),
  heading('bs-cash', 'bs-assets'),
  account('bank', 'bs-cash'),
  heading('bs-customers', 'bs-assets'),
  account('customer', 'bs-customers'),
  heading('bs-liabilities', 'report'),
  heading('bs-suppliers', 'bs-liabilities'),
  account('supplierA', 'bs-suppliers'),
  account('supplierB', 'bs-suppliers'),
  heading('bs-creditors', 'bs-liabilities'),
  heading('bs-employees', 'bs-creditors'),
  account('payroll', 'bs-employees'),
  heading('bs-government', 'bs-creditors'),
  account('vat', 'bs-government'),
  heading('bs-equity', 'report'),
  heading('bs-capital', 'bs-equity'),
  account('capital', 'bs-capital'),
  heading('bs-retained', 'bs-equity'),
  heading('bs-results', 'bs-retained'),
  account('revenue', 'bs-results'),
  account('expense', 'bs-results'),
  account('tax', 'bs-results'),
  heading('bs-dividends', 'bs-retained'),
  account('dividend', 'bs-dividends'),
];

/** Sums as nested parents, the way a profit and loss template is built. */
export const PROFIT_AND_LOSS_NODES: Node[] = [
  heading('pl-net', 'report'),
  heading('pl-before-tax', 'pl-net'),
  heading('pl-revenues', 'pl-before-tax'),
  account('revenue', 'pl-revenues'),
  heading('pl-expenses', 'pl-before-tax'),
  account('expense', 'pl-expenses'),
  heading('pl-tax', 'pl-net'),
  account('tax', 'pl-tax'),
];

const SORT_CODES: Record<string, number> = {
  bank: 110,
  customer: 200,
  supplierA: 500,
  supplierB: 500,
  payroll: 520,
  vat: 530,
  capital: 600,
  dividend: 610,
  revenue: 810,
  expense: 940,
  tax: 999,
};

export const ACCOUNTS: StatementsInput['accounts'] = new Map(
  Object.entries(SORT_CODES).map(([id, sortCode]) => [id, { name: `Account ${id}`, sortCode }]),
);

/** A journal entry: one account debited, one credited, in shekels. */
export type Entry = { year: number; debit: string; credit: string; amount: number };

const entry = (year: number, debit: string, credit: string, amount: number): Entry => ({
  year,
  debit,
  credit,
  amount,
});

export const ENTRIES_2023: Entry[] = [
  entry(2023, 'bank', 'capital', 1000),
  entry(2023, 'bank', 'revenue', 500),
  entry(2023, 'expense', 'bank', 200),
];

export const ENTRIES_2024: Entry[] = [
  entry(2024, 'customer', 'revenue', 2000.4),
  entry(2024, 'expense', 'supplierA', 800.3),
  // paid ahead: supplier B ends 2024 with a debit balance
  entry(2024, 'supplierB', 'bank', 150),
  entry(2024, 'expense', 'payroll', 300),
  entry(2024, 'tax', 'vat', 100),
];

export const ENTRIES_2025: Entry[] = [
  entry(2025, 'customer', 'revenue', 3000.6),
  entry(2025, 'bank', 'customer', 4000),
  // supplier B turns into a creditor, and supplier A is paid more than it is owed
  entry(2025, 'expense', 'supplierB', 1000.2),
  entry(2025, 'supplierA', 'bank', 1200),
  entry(2025, 'expense', 'payroll', 400),
  entry(2025, 'tax', 'vat', 250),
  entry(2025, 'dividend', 'bank', 500),
];

export const ENTRIES: Entry[] = [...ENTRIES_2023, ...ENTRIES_2024, ...ENTRIES_2025];

/** The entries summed per account (credit less debit, in whole agorot) over the three periods. */
export function sumsOf(entries: readonly Entry[], year = YEAR): StatementsInput['sums'] {
  const period = (from: number, to: number): AccountSums => {
    const agorot = new Map<string, number>();
    for (const { year: entryYear, debit, credit, amount } of entries) {
      if (entryYear < from || entryYear > to) {
        continue;
      }
      const cents = Math.round(amount * 100);
      agorot.set(credit, (agorot.get(credit) ?? 0) + cents);
      agorot.set(debit, (agorot.get(debit) ?? 0) - cents);
    }
    return Object.fromEntries([...agorot].map(([id, cents]) => [id, cents / 100]));
  };
  return {
    beforePriorYear: period(0, year - 2),
    priorYear: period(year - 1, year - 1),
    year: period(year, year),
  };
}

const item = (
  key: string,
  label: string,
  side: StatementItemRow['side'],
  nodeIds: string[],
  extra: Partial<StatementItemRow> = {},
): StatementItemRow => ({ kind: 'item', key, label, side, nodeIds, ...extra });

const noteRow = (key: string, label: string, nodeIds: string[]): StatementNoteRow => ({
  key,
  label,
  nodeIds,
});

const sum = (
  kind: StatementSumRow['kind'],
  key: string,
  label: string,
  side: StatementSumRow['side'],
  terms: [string, 1 | -1][],
  labelWhenNegative?: string,
): StatementSumRow => ({
  kind,
  key,
  label,
  ...(labelWhenNegative ? { labelWhenNegative } : {}),
  side,
  terms: terms.map(([key_, sign]) => ({ key: key_, sign })),
});

const headingRow = (key: string, label: string): StatementRow => ({ kind: 'heading', key, label });

export function settings(): StatementsSettings {
  return {
    version: 1,
    templates: { balanceSheet: null, profitAndLoss: null },
    statements: {
      balanceSheet: [
        headingRow('currentAssetsHeading', 'נכסים שוטפים'),
        item('cash', 'מזומנים', 'debit', ['bs-cash']),
        item('customers', 'לקוחות', 'debit', ['bs-customers']),
        item('debtors', 'חייבים', 'debit', [], {
          noteKey: 'debtors',
          noteRows: [noteRow('debtors.advances', 'מקדמות לספקים', [])],
        }),
        sum('subtotal', 'currentAssets', 'סה"כ נכסים שוטפים', 'debit', [
          ['cash', 1],
          ['customers', 1],
          ['debtors', 1],
        ]),
        headingRow('fixedAssetsHeading', 'נכסים בלתי שוטפים'),
        item('fixedAssets', 'רכוש קבוע', 'debit', [], { noteKey: 'fixedAssets' }),
        sum('subtotal', 'nonCurrentAssets', 'סה"כ נכסים בלתי שוטפים', 'debit', [
          ['fixedAssets', 1],
        ]),
        sum('total', 'totalAssets', 'סה"כ נכסים', 'debit', [
          ['currentAssets', 1],
          ['nonCurrentAssets', 1],
        ]),
        headingRow('liabilitiesHeading', 'התחייבויות שוטפות'),
        item('suppliers', 'ספקים', 'credit', ['bs-suppliers'], {
          splitBySignTo: 'debtors.advances',
        }),
        item('creditors', 'זכאים', 'credit', ['bs-creditors'], {
          noteKey: 'creditors',
          noteRows: [
            noteRow('creditors.employees', 'עובדים', ['bs-employees']),
            noteRow('creditors.government', 'מוסדות', ['bs-government']),
          ],
        }),
        sum('subtotal', 'liabilities', 'סה"כ התחייבויות', 'credit', [
          ['suppliers', 1],
          ['creditors', 1],
        ]),
        headingRow('equityHeading', 'הון'),
        item('capital', 'הון מניות', 'credit', ['bs-capital'], { alwaysShow: true }),
        item('retained', 'יתרת עודפים', 'credit', ['bs-retained'], {
          labelWhenNegative: 'יתרת הפסד',
        }),
        sum('subtotal', 'equity', 'סה"כ הון', 'credit', [
          ['capital', 1],
          ['retained', 1],
        ]),
        sum('total', 'totalLiabilitiesAndEquity', 'סה"כ התחייבויות והון', 'credit', [
          ['liabilities', 1],
          ['equity', 1],
        ]),
      ],
      profitAndLoss: [
        item('revenues', 'הכנסות', 'credit', ['pl-revenues']),
        item('expenses', 'הוצאות', 'debit', ['pl-expenses']),
        sum(
          'subtotal',
          'beforeTax',
          'רווח לפני מיסים',
          'credit',
          [
            ['revenues', 1],
            ['expenses', -1],
          ],
          'הפסד לפני מיסים',
        ),
        item('incomeTax', 'מיסים על הכנסה', 'debit', ['pl-tax'], { noteKey: 'incomeTax' }),
        sum(
          'total',
          'netProfit',
          'רווח לתקופה',
          'credit',
          [
            ['beforeTax', 1],
            ['incomeTax', -1],
          ],
          'הפסד לתקופה',
        ),
      ],
    },
    retainedEarnings: {
      title: 'תנועה ביתרת העודפים',
      balanceSheetKey: 'retained',
      profitKey: 'netProfit',
      dividendNodeIds: ['bs-dividends'],
      labels: {
        opening: 'יתרה לתחילת השנה',
        profit: 'רווח לשנה',
        loss: 'הפסד לשנה',
        dividend: 'דיבידנד',
        closing: 'יתרה לסוף השנה',
      },
    },
    notes: [
      {
        key: 'general',
        title: 'כללי',
        reviewed: true,
        blocks: [
          {
            type: 'text',
            body: '{{company}} נוסדה בשנת 2012.\n\nהדוחות ליום {{periodEnd}} אושרו ביום {{approvalDate}}.\nמספרי ההשוואה הם ליום {{priorPeriodEnd}} ({{priorYear}}).',
          },
        ],
      },
      {
        key: 'debtors',
        title: 'חייבים',
        reviewed: true,
        blocks: [{ type: 'breakdown', itemKey: 'debtors' }],
      },
      {
        key: 'creditors',
        title: 'זכאים',
        reviewed: true,
        blocks: [{ type: 'breakdown', itemKey: 'creditors' }],
      },
      {
        key: 'fixedAssets',
        title: 'רכוש קבוע',
        reviewed: true,
        blocks: [{ type: 'breakdown', itemKey: 'fixedAssets' }],
      },
      {
        key: 'incomeTax',
        title: 'מיסים על הכנסה',
        reviewed: true,
        blocks: [
          { type: 'text', body: 'שיעור המס בשנת {{year}} הוא 23%.' },
          { type: 'table', columns: ['שנה', 'שיעור'], rows: [['{{year}}', '23%']] },
        ],
      },
    ],
    comparatives: 'auto',
    company: { nameOverride: null },
    approval: { date: '2026-03-31', signatories: [{ name: 'Dana Example', title: 'דירקטור' }] },
    auditorReport: {
      title: '',
      body: 'ביקרנו את הדוחות הכספיים של {{company}} לשנת {{year}}.',
      signerName: 'Example & Co',
      signerTitle: 'רואי חשבון',
      date: '2026-03-31',
    },
    priorOverrides: {},
  };
}

export function input(overrides: Partial<StatementsInput> = {}): StatementsInput {
  return {
    ownerId: 'owner',
    year: YEAR,
    settings: settings(),
    templates: {
      balanceSheet: { name: 'Balance sheet', nodes: BALANCE_SHEET_NODES },
      profitAndLoss: { name: 'Profit and loss', nodes: PROFIT_AND_LOSS_NODES },
    },
    sums: sumsOf(ENTRIES),
    accounts: ACCOUNTS,
    company: { name: 'Example Software Ltd', registrationNumber: '514000009' },
    ...overrides,
  };
}

/** An item of the settings, to change in a test. */
export function itemOf(
  from: StatementsSettings,
  statement: keyof StatementsSettings['statements'],
  key: string,
): StatementItemRow {
  const row = from.statements[statement].find(candidate => candidate.key === key);
  if (row?.kind !== 'item') {
    throw new Error(`No item ${key}`);
  }
  return row;
}
