import type { LinkNames } from './link-rows.helper.js';
import type {
  StatementItemRow,
  StatementNote,
  StatementNoteRow,
  StatementRow,
  StatementsSettings,
  StatementSumRow,
} from './settings.helper.js';

/**
 * The settings a business starts from when no earlier year has any: the usual layout of a small
 * Israeli company's statements, with the standard Hebrew line names, no links to template nodes
 * and no texts. Initializing a year links the rows to the template headings of the same name
 * (`link-rows.helper.ts`); the person completes the rest.
 */

type Side = StatementItemRow['side'];

/**
 * Other captions a template heading of the preset's rows may have, for linking a row to it
 * (`linkRowsToTemplate`): the one the row had before it was renamed, or another spelling. Only items and note rows are
 * linked, so a renamed subtotal or total needs none. Not part of the settings: nothing is stored.
 */
export const STARTER_LINK_NAMES: LinkNames = {
  profitAndLoss: {
    financeIncome: ['הכנסות מימון, נטו', 'הוצאות מימון, נטו'],
    deferredTaxes: ['מסים נדחים'],
  },
};

const heading = (key: string, label: string): StatementRow => ({ kind: 'heading', key, label });

const item = (
  key: string,
  label: string,
  side: Side,
  extra: Partial<Omit<StatementItemRow, 'kind' | 'key' | 'label' | 'side'>> = {},
): StatementItemRow => ({ kind: 'item', key, label, side, nodeIds: [], ...extra });

/** Note rows of an item, keyed `<item key>.<name>`. */
const noteRows = (itemKey: string, rows: [name: string, label: string][]): StatementNoteRow[] =>
  rows.map(([name, label]) => ({ key: `${itemKey}.${name}`, label, nodeIds: [] }));

const sum = (
  kind: StatementSumRow['kind'],
  key: string,
  label: string,
  side: Side,
  terms: [key: string, sign: 1 | -1][],
  labelWhenNegative?: string,
): StatementSumRow => ({
  kind,
  key,
  label,
  ...(labelWhenNegative ? { labelWhenNegative } : {}),
  side,
  terms: terms.map(([termKey, sign]) => ({ key: termKey, sign })),
});

function balanceSheetRows(): StatementRow[] {
  return [
    heading('currentAssetsHeading', 'נכסים שוטפים'),
    item('cash', 'מזומנים ושווי מזומנים', 'debit'),
    item('digitalAssets', 'נכסים דיגיטליים', 'debit'),
    item('fxDeposits', 'פקדונות מט"ח', 'debit'),
    item('customers', 'לקוחות', 'debit'),
    item('debtors', 'חייבים ויתרות חובה', 'debit', {
      noteKey: 'debtors',
      noteRows: noteRows('debtors', [
        ['incomeReceivable', 'הכנסות לקבל'],
        ['government', 'מוסדות ממשלתיים'],
        ['supplierAdvances', 'מקדמות לספקים'],
        ['prepaidExpenses', 'הוצאות מראש'],
      ]),
    }),
    sum('subtotal', 'currentAssets', 'סה"כ נכסים שוטפים', 'debit', [
      ['cash', 1],
      ['digitalAssets', 1],
      ['fxDeposits', 1],
      ['customers', 1],
      ['debtors', 1],
    ]),
    // Lines of their own after the current assets: under no heading and in no subtotal, each
    // counted in the total. A small company has one or two of them, mostly the fixed assets.
    item('longTermInvestments', 'השקעות לטווח ארוך', 'debit'),
    item('intangibleAssets', 'נכסים בלתי מוחשיים, נטו', 'debit'),
    item('fixedAssets', 'רכוש קבוע, נטו', 'debit'),
    sum('total', 'totalAssets', 'סה"כ נכסים', 'debit', [
      ['currentAssets', 1],
      ['longTermInvestments', 1],
      ['intangibleAssets', 1],
      ['fixedAssets', 1],
    ]),
    heading('currentLiabilitiesHeading', 'התחייבויות שוטפות'),
    // Not split by default: a supplier that was paid ahead stays here. To show such balances as
    // advances, give this row `splitBySignTo: 'debtors.supplierAdvances'`, which prints only then.
    item('suppliers', 'ספקים ונותני שירותים', 'credit'),
    item('creditors', 'זכאים ויתרות זכות', 'credit', {
      noteKey: 'creditors',
      noteRows: noteRows('creditors', [
        ['employees', 'עובדים ומוסדות בגין שכר'],
        ['vacationProvision', 'הפרשה לחופשה והבראה'],
        ['accruedExpenses', 'הוצאות לשלם'],
        ['deferredIncome', 'הכנסות מראש'],
        ['government', 'מוסדות ממשלתיים'],
        ['shareholders', 'בעלי מניות'],
      ]),
    }),
    sum('subtotal', 'currentLiabilities', 'סה"כ התחייבויות שוטפות', 'credit', [
      ['suppliers', 1],
      ['creditors', 1],
    ]),
    heading('equityHeading', 'הון'),
    item('shareCapital', 'הון מניות', 'credit', { noteKey: 'shareCapital', alwaysShow: true }),
    item('retainedEarnings', 'יתרת עודפים', 'credit', { labelWhenNegative: 'יתרת הפסד' }),
    sum('subtotal', 'equity', 'סה"כ הון', 'credit', [
      ['shareCapital', 1],
      ['retainedEarnings', 1],
    ]),
    sum('total', 'totalLiabilitiesAndEquity', 'סה"כ התחייבויות והון', 'credit', [
      ['currentLiabilities', 1],
      ['equity', 1],
    ]),
  ];
}

function profitAndLossRows(): StatementRow[] {
  return [
    item('revenues', 'הכנסות', 'credit'),
    item('operatingExpenses', 'הוצאות תפעול', 'debit'),
    sum(
      'subtotal',
      'grossProfit',
      'רווח גולמי',
      'credit',
      [
        ['revenues', 1],
        ['operatingExpenses', -1],
      ],
      'הפסד גולמי',
    ),
    item('researchAndDevelopment', 'הוצאות מחקר ופיתוח', 'debit', {
      noteKey: 'researchAndDevelopment',
      noteRows: noteRows('researchAndDevelopment', [
        ['salaries', 'משכורות ונלוות לשכר'],
        ['computing', 'מחשוב'],
        ['travelAbroad', 'נסיעות לחו"ל'],
        ['depreciation', 'פחת'],
        ['subcontractors', 'קבלני משנה'],
      ]),
    }),
    item('generalAndAdministrative', 'הוצאות הנהלה וכלליות', 'debit', {
      noteKey: 'generalAndAdministrative',
      noteRows: noteRows('generalAndAdministrative', [
        ['rent', 'שכר דירה'],
        ['officeMaintenance', 'אחזקת משרד'],
        ['professionalServices', 'שירותים מקצועיים'],
        ['marketing', 'שיווק'],
        ['insurance', 'ביטוחים'],
        ['travelAbroad', 'נסיעות לחו"ל'],
        ['taxesAndFees', 'מיסים ואגרות'],
        ['depreciation', 'פחת'],
        ['other', 'אחרות'],
      ]),
    }),
    sum(
      'subtotal',
      'operatingProfit',
      'רווח הפעלה',
      'credit',
      [
        ['grossProfit', 1],
        ['researchAndDevelopment', -1],
        ['generalAndAdministrative', -1],
      ],
      'הפסד הפעלה',
    ),
    // one caption for both signs: an expense prints in brackets
    item('financeIncome', 'הכנסות (הוצאות) מימון, נטו', 'credit'),
    sum(
      'subtotal',
      'profitBeforeTax',
      'רווח לפני מיסים על הכנסה',
      'credit',
      [
        ['operatingProfit', 1],
        ['financeIncome', 1],
      ],
      'הפסד לפני מיסים על הכנסה',
    ),
    item('incomeTax', 'מיסים על הכנסה', 'debit', {
      noteKey: 'incomeTax',
      labelWhenNegative: 'הטבת מס',
    }),
    // one caption for both signs: deferred tax income prints in brackets
    item('deferredTaxes', 'מיסים נדחים', 'debit', { noteKey: 'incomeTax' }),
    // under one tax line it would repeat it, so it prints only when both have a figure
    {
      ...sum(
        'subtotal',
        'totalTaxes',
        'סה"כ מיסים על הכנסה',
        'debit',
        [
          ['incomeTax', 1],
          ['deferredTaxes', 1],
        ],
        'סה"כ הטבת מס',
      ),
      kind: 'subtotal',
      onlyWithSeveralRows: true,
    },
    sum(
      'total',
      'netProfit',
      'רווח נקי השנה',
      'credit',
      [
        ['profitBeforeTax', 1],
        ['totalTaxes', -1],
      ],
      'הפסד השנה',
    ),
  ];
}

const note = (key: string, title: string, blocks: StatementNote['blocks']): StatementNote => ({
  key,
  title,
  reviewed: false,
  blocks,
});

/** A note with the breakdown of each item that has note rows, under the item's key and label. */
function breakdownNotes(rows: StatementRow[]): StatementNote[] {
  return rows.flatMap(row =>
    row.kind === 'item' && row.noteRows?.length
      ? [note(row.key, row.label, [{ type: 'breakdown', itemKey: row.key }])]
      : [],
  );
}

/** A new copy on every call, so a caller may change what it gets. */
export function starterStatementsSettings(): StatementsSettings {
  const balanceSheet = balanceSheetRows();
  const profitAndLoss = profitAndLossRows();
  return {
    version: 1,
    templates: { balanceSheet: null, profitAndLoss: null },
    statements: { balanceSheet, profitAndLoss },
    retainedEarnings: {
      title: 'תנועה ביתרת העודפים',
      balanceSheetKey: 'retainedEarnings',
      profitKey: 'netProfit',
      dividendNodeIds: [],
      labels: {
        opening: 'יתרת עודפים ליום 1 בינואר',
        profit: 'רווח נקי לשנה',
        loss: 'הפסד לשנה',
        dividend: 'דיבידנד שחולק בשנה',
        closing: 'יתרת עודפים ליום 31 בדצמבר',
      },
    },
    notes: [
      note('general', 'כללי', [{ type: 'text', body: '' }]),
      note('accountingPolicies', 'עיקרי המדיניות החשבונאית', [
        { type: 'text', body: '' },
        { type: 'table', columns: ['סוג הנכס', 'שיעור פחת'], rows: [] },
      ]),
      ...breakdownNotes(balanceSheet),
      ...breakdownNotes(profitAndLoss),
      note('shareCapital', 'הון מניות', [
        { type: 'table', columns: ['', 'רשום', 'מונפק ונפרע'], rows: [] },
      ]),
      note('incomeTax', 'מיסים על הכנסה', [{ type: 'text', body: '' }]),
    ],
    comparatives: 'auto',
    company: { nameOverride: null },
    approval: { date: null, signatories: [] },
    auditorReport: { title: '', body: '', signerName: '', signerTitle: '', date: null },
    priorOverrides: {},
  };
}
