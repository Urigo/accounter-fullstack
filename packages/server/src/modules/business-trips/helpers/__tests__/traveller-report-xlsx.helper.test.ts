import xlsx from 'node-xlsx';
import { describe, expect, it } from 'vitest';
import type { BusinessTripSummaryRow } from '../../../../__generated__/types.js';
import { Currency } from '../../../../shared/enums.js';
import { formatFinancialAmount } from '../../../../shared/helpers/index.js';
import { buildTravellerReportXlsx } from '../traveller-report-xlsx.helper.js';
import type { TravellerReport } from '../traveller-report.helper.js';

/** A row of the summary. What was spent is given as a cost, and is negative in the summary */
function row(
  type: BusinessTripSummaryRow['type'],
  { total, ceiling, recognised }: { total: number; ceiling: number; recognised: number },
  { quantity, local = Currency.Ils }: { quantity?: number; local?: Currency } = {},
): BusinessTripSummaryRow {
  const rate = local === Currency.Usd ? 1 : 4;
  return {
    type,
    quantity,
    totalForeignCurrency: formatFinancialAmount(-total, Currency.Usd),
    totalLocalCurrency: formatFinancialAmount(-total * rate, local),
    maxTaxableForeignCurrency: formatFinancialAmount(-ceiling, Currency.Usd),
    maxTaxableLocalCurrency: formatFinancialAmount(-ceiling * rate, local),
    taxableForeignCurrency: formatFinancialAmount(-recognised, Currency.Usd),
    taxableLocalCurrency: formatFinancialAmount(-recognised * rate, local),
    excessExpenditure: formatFinancialAmount((total - recognised) * rate, local),
  };
}

const summaryRows = (local?: Currency) => [
  row('TOTAL', { total: 1800, ceiling: 1660, recognised: 1660 }, { local }),
  row('ACCOMMODATION', { total: 1600, ceiling: 1460, recognised: 1460 }, { quantity: 4, local }),
  row('FLIGHT', { total: 200, ceiling: 200, recognised: 200 }, { local }),
];

const REPORT: TravellerReport = {
  isEvent: false,
  company: 'חברה לדוגמה בע"מ',
  traveller: 'נועה לדוגמה',
  jobTitle: 'מנהלת מכירות',
  tripNumber: 'NoaE091126',
  destination: 'לונדון, בריטניה',
  purpose: 'פגישות עם לקוחות',
  firstDay: '2026-11-09',
  lastDay: '2026-11-13',
  privateDays: 1,
  stops: [
    {
      place: 'לונדון, בריטניה',
      firstDay: '2026-11-09',
      lastDay: '2026-11-13',
      businessDays: 4,
      hasHigherCeilings: true,
    },
  ],
  summary: { usdRate: 4, ceilingIncrease: 0.25, rows: summaryRows() },
  lines: [
    {
      date: '2026-11-09',
      category: 'FLIGHT',
      details: '=TLV – LHR',
      paidBy: 'החברה',
      paid: 200,
      currency: 'USD',
      portion: 1,
      usdCost: 200,
      localCost: 800,
    },
    {
      date: '2026-11-13',
      category: 'ACCOMMODATION',
      details: 'בריטניה · 4 לילות',
      paidBy: 'נועה לדוגמה',
      paid: 2400,
      currency: 'GBP',
      portion: 0.5,
      usdCost: 1600,
      localCost: 6400,
    },
  ],
  ceilings: {
    year: 2026,
    rows: [
      { what: 'FIRST_NIGHTS', regular: 365, onThisTrip: 456.25 },
      { what: 'CAR_DAY', regular: 80, onThisTrip: 80 },
    ],
  },
};

async function read(report: TravellerReport) {
  const sheets = xlsx.parse(await buildTravellerReportXlsx(report), { raw: true, defval: null });
  return Object.fromEntries(
    sheets.map(({ name, data }) => [
      name,
      // cells without a value, such as those a merged one covers, only get in the way
      data.map(cells => cells.filter(cell => cell !== null)).filter(cells => cells.length > 0),
    ]),
  );
}

describe('buildTravellerReportXlsx', () => {
  it('has the report, its expenses and the ceilings it was measured by', async () => {
    const book = await read(REPORT);
    expect(Object.keys(book)).toEqual(['דוח נסיעה', 'הוצאות', 'תקרות']);

    const report = book['דוח נסיעה']!;
    expect(report.slice(0, 2)).toEqual([['דו"ח נסיעה לחו"ל'], ['חברה לדוגמה בע"מ']]);
    expect(report).toContainEqual(['הנוסע', 'נועה לדוגמה', 'תפקיד', 'מנהלת מכירות']);
    expect(report).toContainEqual(['ימים בנסיעה', 5, 'מתוכם ימים פרטיים', 1]);
    expect(report).toContainEqual(['תקרות מוגדלות', 'כן, ב-25%', 'שער הדולר', 4]);
    expect(report).toContainEqual(['לונדון, בריטניה', 46_335, 46_339, 4, 'כן']);
    // costs are above 0, the flight comes first and the total last
    const header = report.findIndex(([label]) => label === 'סוג ההוצאה');
    expect(report.slice(header, header + 4)).toEqual([
      [
        'סוג ההוצאה',
        'לילות או ימים',
        'עלות $',
        'עלות ₪',
        'תקרה $',
        'הוצאה מוכרת $',
        'הוצאה מוכרת ₪',
        'הוצאה עודפת $',
        'הוצאה עודפת ₪',
      ],
      ['טיסה', 200, 800, '–', 200, 800, 0, 0],
      ['מלון', 4, 1600, 6400, 1460, 1460, 5840, 140, 560],
      ['סה"כ', 1800, 7200, '–', 1660, 6640, 140, 560],
    ]);

    expect(book['הוצאות']!.slice(1)).toEqual([
      // as text, whatever it starts with
      [46_335, 'טיסה', '=TLV – LHR', 'החברה', 200, 'USD', 1, 200, 800],
      [46_339, 'מלון', 'בריטניה · 4 לילות', 'נועה לדוגמה', 2400, 'GBP', 0.5, 1600, 6400],
      ['סה"כ', 1800, 7200],
    ]);
    expect(book['תקרות']!.slice(0, 4)).toEqual([
      ['התקרות לשנת 2026'],
      ['סוג ההוצאה', 'תקרה רגילה $', 'התקרה בנסיעה הזאת $'],
      ['לינה, ללילה, בשבעת הלילות הראשונים', 365, 456.25],
      ['השכרת רכב ודלק, ליום', 80, 80],
    ]);
  });

  it('shows every amount once for a business that keeps its books in dollars', async () => {
    const book = await read({
      ...REPORT,
      summary: { ...REPORT.summary, rows: summaryRows(Currency.Usd) },
    });
    expect(book['דוח נסיעה']).toContainEqual(['מלון', 4, 1600, 1460, 1460, 140]);
    expect(book['הוצאות']!.at(-1)).toEqual(['סה"כ', 1800]);
  });

  it('has no ceilings for an event, and says so when the report is not complete', async () => {
    const book = await read({
      ...REPORT,
      isEvent: true,
      ceilings: null,
      summary: { ...REPORT.summary, errors: ['A flight has no class'] },
    });
    expect(Object.keys(book)).toEqual(['דוח נסיעה', 'הוצאות']);
    const [title, , warning] = book['דוח נסיעה']!;
    expect(title).toEqual(['דו"ח אירוע לעובדים']);
    expect(warning![0]).toMatch(/^הדו"ח אינו מלא/);
    expect(book['דוח נסיעה']!.flat()).not.toContain('מצורף לדו"ח');
  });
});
