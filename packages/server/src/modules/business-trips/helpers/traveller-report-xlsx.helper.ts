import writeXlsxFile, { type Cell, type CellObject, type Row } from 'write-excel-file/node';
import type { BusinessTripSummaryRow } from '../../../__generated__/types.js';
import { Currency } from '../../../shared/enums.js';
import { getCurrencySymbol } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  fitToPageWidth,
  rightToLeftText,
} from '../../reports/helpers/depreciation-form-1342-xlsx.helper.js';
import { roundAmount, toExcelDate } from '../../reports/helpers/report-xlsx.helper.js';
import type { business_trip_transaction_type } from '../types.js';
import {
  localCurrencyOf,
  type TravellerReport,
  type TravellerReportCeiling,
} from './traveller-report.helper.js';

/*
 * The report of one traveller's trip abroad as an Excel workbook in Hebrew, for the accountant who
 * files it: the report itself, laid out like the page that is printed, the expenses behind it, and
 * the ceilings it was measured by. Every cell holds a plain value and no formula, because the
 * library cannot write what a formula comes to, and some viewers would show it empty.
 */

const REPORT_SHEET = 'דוח נסיעה';
const EXPENSES_SHEET = 'הוצאות';
const CEILINGS_SHEET = 'תקרות';

const CATEGORIES: Record<business_trip_transaction_type, string> = {
  FLIGHT: 'טיסה',
  ACCOMMODATION: 'מלון',
  TRAVEL_AND_SUBSISTENCE: 'ארוחות והוצאות יומיות אחרות',
  CAR_RENTAL: 'השכרת רכב ודלק',
  OTHER: 'אחר',
};
const SUMMARY_ROWS: Record<string, string> = { ...CATEGORIES, TOTAL: 'סה"כ' };
const SUMMARY_ORDER = Object.keys(SUMMARY_ROWS);
/** The other rows have no ceiling to show */
const HAS_CEILING = new Set<string>(['ACCOMMODATION', 'TRAVEL_AND_SUBSISTENCE', 'CAR_RENTAL']);

const CEILINGS: Record<TravellerReportCeiling['what'], string> = {
  FIRST_NIGHTS: 'לינה, ללילה, בשבעת הלילות הראשונים',
  LATER_NIGHTS: 'לינה, ללילה, מהלילה השמיני: הסכום שמוכר במלואו, ומעליו מוכרים 75%',
  DAY_WITH_LODGING: 'הוצאות שהייה, ליום שיש בו הוצאות לינה',
  DAY_WITHOUT_LODGING: 'הוצאות שהייה, ליום שאין בו הוצאות לינה',
  CAR_DAY: 'השכרת רכב ודלק, ליום',
  CHILD_MONTH: 'חינוך ילדים, לילד לחודש, בשהייה של יותר מ-10 חודשים',
};

/** The papers the tax authority may ask for with the report of a trip abroad */
const PAPERS = [
  'חשבונית כרטיס הטיסה',
  'כרטיסי עלייה למטוס',
  'קבלות מהמלון',
  'קבלות על השכרת רכב ודלק',
  'כרטיסי כניסה לתערוכה או לכנס',
  'פרוספקטים וכרטיסי ביקור שנאספו',
  'הסכמים והזמנות שנחתמו בנסיעה',
  'חשבוניות יבוא ויצוא',
  'רשימת הלקוחות והספקים שהתקיימו איתם פגישות',
];

/** The nine columns of the summary, in characters */
const REPORT_COLUMNS = [30, 12, 14, 14, 14, 14, 14, 14, 14] as const;
const COLUMN_COUNT = REPORT_COLUMNS.length;

type CellStyle = Omit<CellObject, 'value' | 'type'>;

const CELL: CellStyle = { borderStyle: 'thin', alignVertical: 'center' };
const TEXT_CELL: CellStyle = { ...CELL, align: 'right', wrap: true };
const HEADING: CellStyle = {
  ...CELL,
  align: 'center',
  wrap: true,
  fontWeight: 'bold',
  backgroundColor: '#E7E6E6',
};
const LABEL: CellStyle = { ...TEXT_CELL, backgroundColor: '#F2F2F2' };

const AMOUNT_FORMAT = '#,##0.00';

function text(value: string | null | undefined, style: CellStyle = TEXT_CELL): CellObject {
  // always as text, so a name that starts with "=" is never run as a formula
  return value ? { ...style, value, type: String } : { ...style };
}

function amount(value: number | null | undefined, style: CellStyle = CELL): CellObject {
  return value == null
    ? { ...style }
    : { ...style, value: roundAmount(value), type: Number, format: AMOUNT_FORMAT };
}

function number(value: number | null | undefined, style: CellStyle = CELL): CellObject {
  return value == null
    ? { ...style }
    : { ...style, align: 'center', value: Math.round(value * 100) / 100, type: Number };
}

function date(value: TimelessDateString | null, style: CellStyle = CELL): CellObject {
  return value
    ? { ...style, align: 'center', value: toExcelDate(value), type: Date, format: 'dd/mm/yyyy' }
    : { ...style };
}

/** A cell over `span` columns: the library wants the ones it covers to be null */
function across(span: number, cell: CellObject): Cell[] {
  return [{ ...cell, columnSpan: span }, ...Array.from({ length: span - 1 }, () => null)];
}

const headings = (labels: string[]): Row => labels.map(label => text(label, HEADING));
const sectionTitle = (title: string): Row => [
  text(title, { fontWeight: 'bold', fontSize: 12, align: 'right' }),
];

/** Two facts side by side, over the width of the summary */
function facts(label: string, value: CellObject, label2: string, value2: CellObject): Row {
  return [
    text(label, LABEL),
    ...across(3, value),
    ...across(2, text(label2, LABEL)),
    ...across(3, value2),
  ];
}

function yesOrNo(value: boolean): CellObject {
  return text(value ? 'כן' : 'לא');
}

function factRows(report: TravellerReport): Row[] {
  const { summary, isEvent, firstDay, lastDay, privateDays, purpose } = report;
  const nights = summary.rows.find(({ type }) => type === 'ACCOMMODATION')?.quantity ?? 0;
  const dollarRate = localCurrencyOf(report) === Currency.Usd ? null : summary.usdRate;
  const start: CellStyle = { ...TEXT_CELL };
  const increase = Math.round((summary.ceilingIncrease ?? 0) * 1000) / 10;
  const days =
    firstDay && lastDay
      ? (toExcelDate(lastDay).getTime() - toExcelDate(firstDay).getTime()) / 86_400_000 + 1
      : null;

  return [
    facts('הנוסע', text(report.traveller), 'תפקיד', text(report.jobTitle)),
    facts('מספר הנסיעה', text(report.tripNumber), 'יעד עיקרי', text(report.destination)),
    facts('היום הראשון', { ...date(firstDay, start), align: 'right' }, 'היום האחרון', {
      ...date(lastDay, start),
      align: 'right',
    }),
    facts('ימים בנסיעה', { ...number(days, start), align: 'right' }, 'מתוכם ימים פרטיים', {
      ...number(privateDays, start),
      align: 'right',
    }),
    ...(isEvent
      ? []
      : [
          facts('נדרשו הוצאות לינה', yesOrNo(nights > 0), 'לילות לינה', {
            ...number(nights, start),
            align: 'right',
          }),
        ]),
    facts(
      'תקרות מוגדלות',
      text(isEvent ? '–' : increase > 0 ? `כן, ב-${increase}%` : 'לא'),
      'שער הדולר',
      dollarRate ? { ...start, value: dollarRate, type: Number, format: '0.0000' } : text('–'),
    ),
    [
      text('מטרת הנסיעה', LABEL),
      ...across(COLUMN_COUNT - 1, {
        ...text(purpose),
        // a merged cell does not grow with its text
        height: Math.max(1, Math.ceil((purpose?.length ?? 0) / 100)) * 16,
      }),
    ],
  ];
}

function stopRows({ stops }: TravellerReport): Row[] {
  if (stops.length === 0) {
    return [];
  }
  return [
    sectionTitle('תחנות'),
    headings(['מקום', 'מתאריך', 'עד תאריך', 'ימים עסקיים', 'תקרות מוגדלות']),
    ...stops.map(({ place, firstDay, lastDay, businessDays, hasHigherCeilings }): Row => [
      text(place),
      date(firstDay),
      date(lastDay),
      number(businessDays),
      { ...yesOrNo(hasHigherCeilings), align: 'center' },
    ]),
    [],
  ];
}

/** Money spent is negative in the summary, and a cost in the report */
const costOf = (money: { raw: number } | null | undefined) => (money ? -money.raw || 0 : null);

function summaryRows(report: TravellerReport): Row[] {
  const { summary, isEvent } = report;
  const local = localCurrencyOf(report);
  // a business that keeps its books in dollars would see every amount twice
  const showsLocal = local !== null && local !== Currency.Usd;
  const inLocal = <T>(cell: T): T[] => (showsLocal ? [cell] : []);
  const dollar = getCurrencySymbol(Currency.Usd);
  const sign = local ? getCurrencySymbol(local) : '';

  const cells = (row: BusinessTripSummaryRow): Row => {
    const style: CellStyle =
      row.type === 'TOTAL' ? { ...CELL, fontWeight: 'bold', topBorderStyle: 'medium' } : CELL;
    const excess = Math.max(row.taxableForeignCurrency.raw - row.totalForeignCurrency.raw, 0);
    return [
      text(SUMMARY_ROWS[row.type] ?? row.type, { ...style, align: 'right' }),
      number(isEvent ? null : row.quantity, style),
      amount(costOf(row.totalForeignCurrency), style),
      ...inLocal(amount(costOf(row.totalLocalCurrency), style)),
      !isEvent && HAS_CEILING.has(row.type)
        ? amount(costOf(row.maxTaxableForeignCurrency), style)
        : text('–', { ...style, align: 'center' }),
      amount(costOf(row.taxableForeignCurrency), style),
      ...inLocal(amount(costOf(row.taxableLocalCurrency), style)),
      amount(excess, style),
      ...inLocal(amount(row.excessExpenditure?.raw, style)),
    ];
  };

  return [
    sectionTitle(isEvent ? 'העלות' : 'כמה מוכר לצורכי מס'),
    headings([
      'סוג ההוצאה',
      'לילות או ימים',
      `עלות ${dollar}`,
      ...inLocal(`עלות ${sign}`),
      `תקרה ${dollar}`,
      `הוצאה מוכרת ${dollar}`,
      ...inLocal(`הוצאה מוכרת ${sign}`),
      `הוצאה עודפת ${dollar}`,
      ...inLocal(`הוצאה עודפת ${sign}`),
    ]),
    ...summary.rows
      .toSorted((a, b) => SUMMARY_ORDER.indexOf(a.type) - SUMMARY_ORDER.indexOf(b.type))
      .map(cells),
    [],
  ];
}

function closingRows({ isEvent }: TravellerReport): Row[] {
  const plain: CellStyle = { align: 'right' };
  const line: CellStyle = { align: 'right', topBorderStyle: 'thin' };
  const papers = isEvent ? [] : PAPERS;
  const half = Math.ceil(papers.length / 2);
  return [
    ...(papers.length ? [sectionTitle('מצורף לדו"ח')] : []),
    ...papers.slice(0, half).map((paper, index): Row => {
      const other = papers[half + index];
      return [
        ...across(4, text(`☐ ${paper}`, plain)),
        ...across(5, text(other ? `☐ ${other}` : null, plain)),
      ];
    }),
    [],
    [],
    [
      text('תאריך', line),
      null,
      ...across(3, text('חתימת הנוסע', line)),
      null,
      ...across(3, text('חתימת המנהל', line)),
    ],
  ];
}

function reportRows(report: TravellerReport): Row[] {
  const centred: CellStyle = { align: 'center', fontWeight: 'bold' };
  return [
    across(
      COLUMN_COUNT,
      text(report.isEvent ? 'דו"ח אירוע לעובדים' : 'דו"ח נסיעה לחו"ל', {
        ...centred,
        fontSize: 16,
      }),
    ),
    across(COLUMN_COUNT, text(report.company, { ...centred, fontSize: 13 })),
    ...(report.summary.errors?.length
      ? [
          across(
            COLUMN_COUNT,
            text('הדו"ח אינו מלא: חסרים פרטים בנסיעה. השלימו אותם והפיקו אותו מחדש.', {
              ...centred,
              textColor: '#C00000',
            }),
          ),
        ]
      : []),
    [],
    ...factRows(report),
    [],
    ...stopRows(report),
    ...summaryRows(report),
    ...closingRows(report),
  ];
}

function expenseRows(report: TravellerReport): Row[] {
  const { lines } = report;
  const local = localCurrencyOf(report);
  const showsLocal = local !== null && local !== Currency.Usd;
  const inLocal = <T>(cell: T): T[] => (showsLocal ? [cell] : []);
  const total: CellStyle = { ...CELL, fontWeight: 'bold', topBorderStyle: 'medium' };
  const sum = (costs: (number | null)[]) =>
    costs.reduce<number>((all, cost) => all + (cost ?? 0), 0);
  return [
    headings([
      'תאריך',
      'סוג ההוצאה',
      'פרטי ההוצאה',
      'שולם על ידי',
      'הסכום ששולם',
      'מטבע',
      'חלקו של הנוסע',
      `עלות ${getCurrencySymbol(Currency.Usd)}`,
      ...inLocal(`עלות ${local ? getCurrencySymbol(local) : ''}`),
    ]),
    ...lines.map((line): Row => [
      date(line.date),
      text(CATEGORIES[line.category]),
      text(line.details),
      text(line.paidBy),
      amount(line.paid),
      text(line.currency, { ...CELL, align: 'center' }),
      { ...CELL, align: 'center', value: line.portion, type: Number, format: '0.0%' },
      amount(line.usdCost),
      ...inLocal(amount(line.localCost)),
    ]),
    [
      text('סה"כ', { ...total, align: 'right' }),
      ...Array.from({ length: 6 }, () => ({ ...total })),
      amount(sum(lines.map(({ usdCost }) => usdCost)), total),
      ...inLocal(amount(sum(lines.map(({ localCost }) => localCost)), total)),
    ],
  ];
}

function ceilingRows({ year, rows }: NonNullable<TravellerReport['ceilings']>): Row[] {
  const dollar = getCurrencySymbol(Currency.Usd);
  const note = (value: string): Row => [text(value, { align: 'right' })];
  return [
    sectionTitle(`התקרות לשנת ${year}`),
    headings(['סוג ההוצאה', `תקרה רגילה ${dollar}`, `התקרה בנסיעה הזאת ${dollar}`]),
    ...rows.map(({ what, regular, onThisTrip }): Row => [
      text(CEILINGS[what]),
      amount(regular),
      amount(onThisTrip),
    ]),
    [],
    note('לפי תקנה 2(2) לתקנות מס הכנסה (ניכוי הוצאות מסויימות).'),
    note('במדינות שברשימה שבתקנות גדלות תקרות הלינה והשהייה ב-25%.'),
    note('בנסיעה לכמה מקומות ההגדלה היא לפי חלק הימים העסקיים שהיו במדינות האלה.'),
  ];
}

/** The report as an .xlsx workbook */
export async function buildTravellerReportXlsx(report: TravellerReport): Promise<Buffer> {
  const page = { rightToLeft: true, orientation: 'landscape' } as const;
  return writeXlsxFile(
    [
      {
        ...page,
        sheet: REPORT_SHEET,
        data: reportRows(report),
        columns: REPORT_COLUMNS.map(width => ({ width })),
        showGridLines: false,
      },
      {
        ...page,
        sheet: EXPENSES_SHEET,
        data: expenseRows(report),
        columns: [12, 28, 44, 32, 14, 8, 12, 14, 14].map(width => ({ width })),
        stickyRowsCount: 1,
      },
      ...(report.ceilings
        ? [
            {
              ...page,
              sheet: CEILINGS_SHEET,
              data: ceilingRows(report.ceilings),
              columns: [70, 18, 24].map(width => ({ width })),
            },
          ]
        : []),
    ],
    {
      fontFamily: 'Calibri',
      fontSize: 11,
      features: [fitToPageWidth(), rightToLeftText()],
    },
  ).toBuffer();
}
