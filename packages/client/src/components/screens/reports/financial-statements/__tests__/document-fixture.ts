/**
 * An invented document of a small company's financial statements, shaped as the screen's query
 * answers it. The tests mock `useFragment` to hand back its key, so this plain data stands for
 * every fragment of the document.
 */

type Figure = { text: string } | null;

export type RowFixture = {
  key: string;
  kind: 'HEADING' | 'ITEM' | 'SUBTOTAL' | 'TOTAL' | 'NOTE_ROW';
  label: string;
  noteNumber: number | null;
  current: Figure;
  prior: Figure;
  footnote: string | null;
};

const figure = (text: string | null): Figure => (text === null ? null : { text });

export const row = (
  kind: RowFixture['kind'],
  key: string,
  label: string,
  current: string | null = null,
  prior: string | null = null,
  extra: Partial<Pick<RowFixture, 'noteNumber' | 'footnote'>> = {},
): RowFixture => ({
  key,
  kind,
  label,
  noteNumber: null,
  current: figure(current),
  prior: figure(prior),
  footnote: null,
  ...extra,
});

export type CheckFixture = {
  key: string;
  status: 'PASS' | 'FAIL' | 'INFO';
  message: string;
  details: string[];
};

export const CHECKS: CheckFixture[] = [
  { key: 'links', status: 'PASS', message: 'Every linked node is in its template.', details: [] },
  {
    key: 'all-placed',
    status: 'FAIL',
    message: 'Made-up sentence: 2 accounts sit under no row.',
    details: ['Made-up bank account: 1,000.00', 'Made-up supplier: 250.00'],
  },
  {
    key: 'shown-sums',
    status: 'INFO',
    message: 'Made-up sentence: one printed total differs by 1.',
    details: ['Made-up total row: 1'],
  },
  {
    key: 'notes-reviewed',
    status: 'FAIL',
    message: 'Made-up sentence: 1 note is not reviewed.',
    details: ['Made-up note'],
  },
];

export function statementsFixture(over: Record<string, unknown> = {}) {
  return {
    id: 'owner:2025',
    year: 2025,
    status: 'DRAFT',
    finalizedAt: null as string | null,
    finalizeReason: null as string | null,
    differsFromFinal: null as boolean | null,
    differsFromFinalByRounding: null as boolean | null,
    hasComparatives: true,
    periodEnd: '2025-12-31',
    company: { name: 'אקמה תוכנה בע"מ', registrationNumber: '515000000' },
    titles: {
      document: 'דוחות כספיים',
      balanceSheet: 'מאזן',
      profitAndLoss: 'דוח רווח והפסד',
      notes: 'ביאורים לדוחות הכספיים',
      contents: 'תוכן העניינים',
      note: 'ביאור',
      currency: 'ש"ח',
    },
    contents: [
      { key: 'balanceSheet', title: 'מאזן' },
      { key: 'profitAndLoss', title: 'דוח רווח והפסד' },
      { key: 'notes', title: 'ביאורים לדוחות הכספיים' },
    ],
    balanceSheet: {
      rows: [
        row('HEADING', 'currentAssetsHeading', 'נכסים שוטפים'),
        row('ITEM', 'cash', 'מזומנים ושווי מזומנים', '46,000', '16,000'),
        row('ITEM', 'customers', 'לקוחות', '25,000', '-', { footnote: '*' }),
        row('ITEM', 'debtors', 'חייבים ויתרות חובה', '3,000', '2,000', { noteNumber: 2 }),
        row('SUBTOTAL', 'currentAssets', 'סה"כ נכסים שוטפים', '74,000', '18,000'),
        row('TOTAL', 'totalAssets', 'סה"כ נכסים', '74,000', '18,000'),
        row('ITEM', 'retainedEarnings', 'יתרת הפסד', '(4,000)', '17,000'),
      ],
    },
    profitAndLoss: {
      rows: [
        row('ITEM', 'revenues', 'הכנסות', '60,000', '40,000'),
        row('ITEM', 'operatingExpenses', 'הוצאות תפעול', '20,000', '10,000'),
        row('TOTAL', 'netProfit', 'רווח לתקופה', '40,000', '30,000'),
      ],
    },
    retainedEarnings: {
      title: 'תנועה ביתרת העודפים',
      dividendInBrackets: true,
      rows: [
        row('ITEM', 'opening', 'יתרת עודפים ליום 1 בינואר', '30,000', '-'),
        row('ITEM', 'profit', 'רווח נקי לשנה', '40,000', '30,000'),
        row('TOTAL', 'closing', 'יתרת עודפים ליום 31 בדצמבר', '70,000', '30,000'),
      ],
    },
    notes: [
      {
        key: 'general',
        number: 1,
        title: 'כללי',
        blocks: [
          {
            __typename: 'FinancialStatementsTextBlock',
            paragraphs: ['אקמה תוכנה בע"מ עוסקת בפיתוח תוכנה.', 'החברה הוקמה בשנת 2019.'],
          },
        ],
      },
      {
        key: 'debtors',
        number: 2,
        title: 'חייבים ויתרות חובה',
        blocks: [
          {
            __typename: 'FinancialStatementsBreakdownBlock',
            rows: [
              row('NOTE_ROW', 'debtors.government', 'מוסדות ממשלתיים', '2,000', '2,000'),
              row('NOTE_ROW', 'debtors.prepaidExpenses', 'הוצאות מראש', '1,000', '-'),
            ],
            total: row('TOTAL', 'debtors', 'סה"כ', '3,000', '2,000'),
          },
        ],
      },
      {
        key: 'shareCapital',
        number: 3,
        title: 'הון מניות',
        blocks: [
          {
            __typename: 'FinancialStatementsTableBlock',
            columns: ['', 'רשום', 'מונפק ונפרע'],
            tableRows: [['מניות רגילות בנות 1 ש"ח', '10,000', '1,000']],
            totalRow: false,
            headerGroups: [] as { label: string; span: number }[],
          },
        ],
      },
    ],
    auditorReport: null,
    approval: { date: '2026-03-15', signatories: [{ name: 'דנה לוי', title: 'דירקטורית' }] },
    footnotes: [
      { marker: '*', text: 'סווג מחדש.' },
      { marker: '**', text: 'הערה שאף שורה אינה מפנה אליה.' },
    ],
    integralNotesLine: 'הביאורים המצורפים מהווים חלק בלתי נפרד מהדוחות הכספיים.' as string | null,
    checks: CHECKS,
    ...over,
  };
}

export const AUDITOR_REPORT = {
  title: 'דוח רואה החשבון המבקר',
  paragraphs: ['ביקרנו את המאזן המצורף של אקמה תוכנה בע"מ.', 'לדעתנו, הדוחות משקפים באופן נאות.'],
  signerName: 'כהן ושות\'',
  signerTitle: 'רואי חשבון',
  date: '2026-03-20',
  signatureLine: false,
};
