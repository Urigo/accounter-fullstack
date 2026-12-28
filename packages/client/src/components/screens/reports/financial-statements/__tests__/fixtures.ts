import type { StatementsSettings, TemplateNode } from '../settings-types.js';

/** Invented settings of a small company: enough rows to exercise every kind. */
export function settingsFixture(): StatementsSettings {
  return {
    version: 1,
    templates: { balanceSheet: null, profitAndLoss: null },
    statements: {
      balanceSheet: [
        { kind: 'heading', key: 'currentAssetsHeading', label: 'נכסים שוטפים' },
        { kind: 'item', key: 'cash', label: 'מזומנים ושווי מזומנים', side: 'debit', nodeIds: [] },
        {
          kind: 'item',
          key: 'customers',
          label: 'לקוחות',
          side: 'debit',
          nodeIds: ['bs-customers'],
        },
        {
          kind: 'item',
          key: 'debtors',
          label: 'חייבים ויתרות חובה',
          side: 'debit',
          nodeIds: [],
          noteKey: 'debtors',
          noteRows: [
            { key: 'debtors.government', label: 'מוסדות ממשלתיים', nodeIds: ['bs-government'] },
            { key: 'debtors.supplierAdvances', label: 'מקדמות לספקים', nodeIds: [] },
          ],
        },
        {
          kind: 'subtotal',
          key: 'currentAssets',
          label: 'סה"כ נכסים שוטפים',
          side: 'debit',
          terms: [
            { key: 'cash', sign: 1 },
            { key: 'customers', sign: 1 },
            { key: 'debtors', sign: 1 },
          ],
        },
        {
          kind: 'item',
          key: 'suppliers',
          label: 'ספקים ונותני שירותים',
          side: 'credit',
          nodeIds: ['bs-gone'],
          splitBySignTo: 'debtors.supplierAdvances',
        },
        {
          kind: 'item',
          key: 'retainedEarnings',
          label: 'יתרת עודפים',
          labelWhenNegative: 'יתרת הפסד',
          side: 'credit',
          nodeIds: ['bs-retained'],
        },
      ],
      profitAndLoss: [
        { kind: 'item', key: 'revenues', label: 'הכנסות', side: 'credit', nodeIds: ['pl-revenues'] },
        {
          kind: 'item',
          key: 'operatingExpenses',
          label: 'הוצאות תפעול',
          side: 'debit',
          nodeIds: ['pl-expenses'],
        },
        {
          kind: 'total',
          key: 'netProfit',
          label: 'רווח לתקופה',
          labelWhenNegative: 'הפסד לתקופה',
          side: 'credit',
          terms: [
            { key: 'revenues', sign: 1 },
            { key: 'operatingExpenses', sign: -1 },
          ],
        },
      ],
    },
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
      { key: 'general', title: 'כללי', reviewed: false, blocks: [{ type: 'text', body: '' }] },
      {
        key: 'debtors',
        title: 'חייבים ויתרות חובה',
        reviewed: true,
        blocks: [{ type: 'breakdown', itemKey: 'debtors' }],
      },
      {
        key: 'shareCapital',
        title: 'הון מניות',
        reviewed: false,
        blocks: [{ type: 'table', columns: ['', 'רשום'], rows: [['מניות רגילות', '1,000']] }],
      },
    ],
    comparatives: 'auto',
    company: { nameOverride: null },
    approval: { date: null, signatories: [] },
    auditorReport: { title: '', body: '', signerName: '', signerTitle: '', date: null },
    priorOverrides: { 'debtors.government': { amount: 1200, remark: 'reclassified' } },
  };
}

const heading = (id: string, parent: string, label: string): TemplateNode => ({
  id,
  parent,
  label,
  isHeading: true,
});
const account = (id: string, parent: string, label: string): TemplateNode => ({
  id,
  parent,
  label,
  isHeading: false,
});

/** An invented balance sheet template: headings, and accounts under them. */
export const BALANCE_SHEET_NODES: TemplateNode[] = [
  heading('bs-current', '0', 'נכסים שוטפים'),
  heading('bs-customers', 'bs-current', 'לקוחות'),
  account('acc-globex', 'bs-customers', 'גלובקס מדיה'),
  heading('bs-government', 'bs-current', 'מוסדות ממשלתיים'),
  account('acc-vat', 'bs-government', 'מע"מ'),
  heading('bs-advances', 'bs-current', 'מקדמות לספקים'),
  account('acc-initech', 'bs-advances', 'איניטק ציוד'),
  heading('bs-equity', '0', 'הון'),
  heading('bs-retained', 'bs-equity', 'יתרת עודפים'),
  account('acc-retained', 'bs-retained', 'עודפים'),
];

/** An invented profit and loss template. */
export const PROFIT_AND_LOSS_NODES: TemplateNode[] = [
  heading('pl-revenues', '0', 'הכנסות'),
  account('acc-sales', 'pl-revenues', 'מכירות'),
  heading('pl-expenses', '0', 'הוצאות תפעול'),
  account('acc-rent', 'pl-expenses', 'שכירות'),
];

/** A template as the query returns it, for a test that mocks `readInlineData` away. */
export function reportOf(name: string, nodes: readonly TemplateNode[]) {
  return {
    id: `owner-${name}`,
    name,
    template: nodes.map(node => ({
      id: node.id,
      parent: node.parent,
      text: node.label,
      droppable: node.isHeading,
      data: { hebrewText: null },
    })),
  };
}
