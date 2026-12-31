import { TENANT_TIMEZONE } from '../../../shared/constants.js';
import { getTimelessDateYear, instantToTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { IGetDepreciationDisposalsByIdsResult } from '../../depreciation/types.js';
import type {
  RoundedDepreciationReportAssetRecord,
  RoundedDepreciationReportData,
  RoundedDepreciationReportSummaryRecord,
} from './depreciation-report-data.helper.js';

/*
 * Form 1342 (יא), "פרטים על נכסים שניתן לתבוע עבורם פחת", as one model: the single source of truth
 * for every rendering of it (the client's print view and the server's XLSX export). A renderer
 * lays this model out and formats it; it adds no Hebrew text and does no arithmetic of its own.
 *
 * The layout and wording follow the accountant's working paper (the `טמפלט` sheet) and the official
 * form. Amounts are whole shekels, taken from the rounded report (`roundDepreciationReport`), so the
 * form agrees with the screen. Columns 3, 8 and 10 are derived from the printed columns so that the
 * arithmetic printed in the column headings holds on every row:
 * - col 3 = col 4 − col 2
 * - col 8 = col 9 − col 7
 * - col 10 = col 4 − col 9
 * The report engine works in whole shekels, so col 10 equals the report's own (rounded) net value.
 * If it ever stopped doing so, deriving keeps the printed arithmetic right, and the form could
 * differ from the screen's net value by a shekel of rounding.
 *
 * How the year's sales, write-offs and cost refunds show in the amount columns is decided in one
 * place, `presentAmounts`: sales and write-offs gross, cost refunds net. So in a year with a sale or
 * a write-off, columns 4, 9 and 10 of the totals are not the year-end balances of the books; the
 * `DISPOSED` row under the grand total gives the difference (see `disposedRow`).
 */

/* ------------------------------------------- model ------------------------------------------- */

export type Form1342RowKind =
  | 'CATEGORY_HEADER'
  | 'ASSET'
  | 'CATEGORY_TOTAL'
  | 'GRAND_TOTAL'
  /** Under the grand total, only in a year with a sale or write-off: what left the books */
  | 'DISPOSED';

/** A remark in column 11, or an entry of the notes key. `code` is null for a free-text reason. */
export type Form1342Note = {
  code: string | null;
  text: string;
};

export type Form1342GroupHeading = {
  label: string;
  firstColumn: number;
  lastColumn: number;
};

export type Form1342Texts = {
  formNumber: string;
  ordinance: string;
  regulations: string;
  subtitle: string;
  /** The header field labels include the template's trailing colon: "משרד פקיד השומה:" */
  assessingOfficeLabel: string;
  taxFileNumberLabel: string;
  nameLabel: string;
  taxYearLabel: string;
  groupHeadings: Form1342GroupHeading[];
  totalDepreciationLabel: string;
  /** "שם המייצג לזיהוי בלבד:", the label of the representative line (for a blank line to fill in) */
  representativeLabel: string;
};

/** Which row field a sub-column of column 1 shows: description, purchaseDate or activationDate */
export type Form1342SubColumnKey = 'DESCRIPTION' | 'PURCHASE_DATE' | 'ACTIVATION_DATE';

export type Form1342SubColumn = {
  key: Form1342SubColumnKey;
  label: string;
};

export type Form1342Column = {
  number: number;
  /** The heading, without the formula hint */
  label: string;
  /** e.g. "(טור 2+3)"; null when the column has none */
  formulaHint: string | null;
  /** Column 1 only: its three sub-columns, in order */
  subColumns: Form1342SubColumn[] | null;
};

export type Form1342Header = {
  /** מספר תיק: the business's government ID */
  taxFileNumber: string | null;
  /** שם: the Hebrew name, or the name when there is no Hebrew name */
  name: string;
  /** שנת המס */
  taxYear: number;
  /** משרד פקיד השומה */
  assessingOffice: string | null;
};

export type Form1342Row = {
  /** Unique to the row within the report's business and year (heading and total rows included) */
  id: string;
  kind: Form1342RowKind;
  /** The text in column 1 of every row but ASSET rows, where it is null */
  label: string | null;
  /** The group number (from 1) of CATEGORY_HEADER, ASSET and CATEGORY_TOTAL rows */
  categoryNumber: number | null;
  /** col 1, ASSET rows only */
  description: string | null;
  /** col 1, ASSET rows only */
  purchaseDate: TimelessDateString | null;
  /** col 1, ASSET rows only */
  activationDate: TimelessDateString | null;
  /** col 2; null when 0 (an asset bought during the year) */
  originalCost: number | null;
  /** col 3 = col 4 − col 2; null when 0 */
  yearChanges: number | null;
  /** col 4 */
  totalDepreciableCost: number | null;
  /** col 5, in percent (33, 12.5); ASSET and CATEGORY_HEADER rows only */
  statutoryRate: number | null;
  /** col 6, in percent, unrounded: col 7 / col 4 × 100; ASSET rows with a cost only */
  claimedRate: number | null;
  /** col 7 */
  yearDepreciation: number | null;
  /** col 8 = col 9 − col 7 */
  pastAccumulatedDepreciation: number | null;
  /** col 9 */
  totalDepreciation: number | null;
  /** col 10 = col 4 − col 9 */
  netValue: number | null;
  /**
   * col 11, ASSET rows only: sale (`מכ`) and write-off (`גר`) notes by date, then the cost refund
   * note (`מ`), then the reason (no code) for a claimed rate that differs from the statutory one
   */
  notes: Form1342Note[];
};

export type Form1342Instruction = {
  column: 1 | 3 | 4 | 6;
  /** "טור N", as the official form prefixes each instruction */
  label: string;
  text: string;
};

export type Form1342Representative = {
  name: string | null;
  license: string | null;
  /** The full line, or null when there is no representative name */
  line: string | null;
};

export type Form1342Footer = {
  instructionsHeading: string;
  /** Columns 1, 3, 4 and 6 */
  instructions: Form1342Instruction[];
  notesKeyHeading: string;
  /** Every code of the key, including those the form does not generate yet */
  notesKey: Form1342Note[];
  representative: Form1342Representative;
  /** When the form was produced (the `DateTime` scalar serializes it as ISO 8601) */
  generatedAt: Date;
  /** dd/MM/yyyy, Asia/Jerusalem */
  generatedDate: string;
  /** HH:mm, Asia/Jerusalem */
  generatedTime: string;
  generatedDateLabel: string;
  generatedTimeLabel: string;
  generatedBy: string;
  /** "הופק בתאריך <date> בשעה <time> ע"י מערכת אקאונטר" */
  generatedLine: string;
};

export type Form1342 = {
  texts: Form1342Texts;
  columns: Form1342Column[];
  header: Form1342Header;
  rows: Form1342Row[];
  /** The "סה"כ פחת" box: the grand total of column 7 */
  totalYearDepreciation: number;
  footer: Form1342Footer;
};

/** What the form needs from the admin business */
export type Form1342BusinessInput = {
  name: string;
  hebrewName?: string | null;
  governmentId?: string | null;
  taxAssessingOffice?: string | null;
  taxRepresentativeName?: string | null;
  taxRepresentativeLicense?: string | null;
};

/* -------------------------------------- static content -------------------------------------- */

export const FORM_1342_TEXTS: Form1342Texts = {
  formNumber: 'טופס 1342 (יא)',
  ordinance: 'פקודת מס הכנסה',
  regulations: 'תקנות מס הכנסה (פחת)',
  subtitle:
    'פרטים על נכסים שניתן לתבוע עבורם פחת לפי סעיף 21 לפקודה וסעיף 3 לחוק התיאומים ועל פחת הנתבע כניכוי לפי אותם סעיפים',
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
};

export const FORM_1342_COLUMNS: Form1342Column[] = [
  {
    number: 1,
    label: 'רשימת הנכסים ותיאורם',
    formulaHint: null,
    subColumns: [
      { key: 'DESCRIPTION', label: 'רשימת הנכסים ותיאורם' },
      { key: 'PURCHASE_DATE', label: 'תאריך הרכישה או השינוי' },
      { key: 'ACTIVATION_DATE', label: 'תאריך הפעלת הנכס' },
    ],
  },
  { number: 2, label: 'המחיר המקורי', formulaHint: null, subColumns: null },
  { number: 3, label: 'שינויי השנה', formulaHint: null, subColumns: null },
  { number: 4, label: 'סה"כ נכסים בני פחת', formulaHint: '(טור 2+3)', subColumns: null },
  { number: 5, label: 'שיעור הפחת הקבוע עפ"י דין', formulaHint: null, subColumns: null },
  { number: 6, label: 'שיעור הפחת הנתבע', formulaHint: null, subColumns: null },
  { number: 7, label: 'הפחת הנתבע השנה', formulaHint: '(טור 4x6)', subColumns: null },
  { number: 8, label: 'פחת נצבר בשנות מס קודמות', formulaHint: null, subColumns: null },
  { number: 9, label: 'סה"כ פחת', formulaHint: '(טור 7+8)', subColumns: null },
  { number: 10, label: 'עלות מופחתת', formulaHint: '(טור 4-9)', subColumns: null },
  { number: 11, label: 'הערות', formulaHint: null, subColumns: null },
];

export const FORM_1342_INSTRUCTIONS_HEADING = "הנחיות לטור מס'";

export const FORM_1342_INSTRUCTIONS: Form1342Instruction[] = [
  {
    column: 1,
    label: 'טור 1',
    text: 'יש לפרט את הנכסים שבבעלותך, לרבות נכסים שיצאו משימוש, או שהופחתו כליל ולא נמכרו, או שטרם הופעלו אך מיועדים לכך. שינוי מהותי בנכס, שלא הותר כהוצאה והמתווסף למחיר המקורי, יירשם בשורה נפרדת מתחת לנכס אם נעשה שלא במועד רכישתו. יצא נכס מכלל שימוש או נמכר, יש לציין את התאריך לכך בטור 11, ואם נתקבלה תמורה ממכירתו - את סכום התמורה.',
  },
  {
    column: 3,
    label: 'טור 3',
    text: 'רכישות חדשות, הוספות, שינויים שכלולים והרחבות, לרבות כל ההוצאות שהוצאו בעד הנכס עד הפעלתו, אם הופעל, או עד תום שנת המס - אם טרם הופעל.',
  },
  {
    column: 4,
    label: 'טור 4',
    text: 'יש לרשום רק נכסים בני פחת, היינו המזכים בניכוי בעד הפחת עפ"י סעיף 21  לפקודה וסעיף 3 לחוק התיאומים.',
  },
  {
    column: 6,
    label: 'טור 6',
    text: 'יש לציין בטור 11 את הסיבה לתביעת שיעור פחת שונה מזה הקבוע עפ"י דין.',
  },
];

/** Note codes the form generates */
export const FORM_1342_NOTE_CODES = {
  SALE: 'מכ',
  WRITE_OFF: 'גר',
  COST_REFUND: 'מ',
} as const;

export const FORM_1342_NOTES_KEY_HEADING = 'מפתח הערות';

export const FORM_1342_NOTES_KEY: Form1342Note[] = [
  { code: '*', text: 'חישוב לפי יתרה פוחתת' },
  { code: FORM_1342_NOTE_CODES.SALE, text: 'הנכס נמכר בתאריך ... בתמורה לסך של ...' },
  { code: FORM_1342_NOTE_CODES.WRITE_OFF, text: 'הנכס נגרע בתאריך ...' },
  { code: FORM_1342_NOTE_CODES.COST_REFUND, text: 'מחיר מקורי לפני קיזוז' },
  { code: 'רה', text: 'רווח הון שקוזז' },
  { code: 'מע', text: 'מענק השקעה שקוזז' },
];

/** Reasons (without a code) for a claimed rate (col 6) that differs from the statutory one (col 5) */
export const FORM_1342_RATE_REASONS = {
  PART_YEAR: 'חלק שנה',
  REDUCED_RATE: 'שיעור מופחת',
  DEPRECIATION_COMPLETED: 'השלמת הפחתה',
  FULLY_DEPRECIATED: 'הופחת כליל',
} as const;

const GENERATED_DATE_LABEL = 'הופק בתאריך';
const GENERATED_TIME_LABEL = 'בשעה';
const GENERATED_BY = 'ע"י מערכת אקאונטר';
const GRAND_TOTAL_LABEL = 'סה"כ כללי';
const DISPOSED_LABEL = 'מזה: נכסים שנמכרו או נגרעו במהלך השנה, שאינם ביתרה לסוף השנה';

/* ---------------------------------------- formatting ---------------------------------------- */

/** dd/MM/yyyy */
export function formatForm1342Date(date: TimelessDateString): string {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

const shekelFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** ₪ and the amount rounded to whole shekels, with thousands separators: ₪12,345 */
export function formatForm1342Shekels(amount: number): string {
  return `₪${shekelFormatter.format(Math.round(amount))}`;
}

const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TENANT_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** HH:mm in Asia/Jerusalem */
function formatJerusalemTime(instant: Date): string {
  const parts = timeFormatter.formatToParts(instant);
  const hour = parts.find(part => part.type === 'hour')?.value ?? '00';
  const minute = parts.find(part => part.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}

/** Trimmed text, or null when missing or blank */
function textOrNull(value?: string | null): string | null {
  return value?.trim() || null;
}

function nullIfZero(value: number): number | null {
  return value === 0 ? null : value;
}

function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/* ------------------------------------------- notes ------------------------------------------- */

type AssetEvent = Pick<
  IGetDepreciationDisposalsByIdsResult,
  'id' | 'type' | 'disposal_date' | 'proceeds'
>;

function compareEvents(a: AssetEvent, b: AssetEvent) {
  if (a.disposal_date !== b.disposal_date) {
    return a.disposal_date < b.disposal_date ? -1 : 1;
  }
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
}

/**
 * The year's events of an asset. The report already restricts `disposals` and `costRefunds` to the
 * report year (they are the events of the engine's report-year result); this filter keeps the form
 * right if that ever changes.
 */
function eventsInYear<T extends AssetEvent>(events: readonly T[], year: number): T[] {
  return events
    .filter(event => getTimelessDateYear(event.disposal_date) === year)
    .sort(compareEvents);
}

/**
 * `מכ` and `גר` notes, one per sale or write-off, by date. Unless a single one removed all that was
 * left of the asset, each says that it was of a part, with the cost that left.
 */
function disposalNotes(
  disposals: readonly AssetEvent[],
  {
    disposedCostById,
    closedByDisposal,
  }: Pick<RoundedDepreciationReportAssetRecord, 'disposedCostById' | 'closedByDisposal'>,
): Form1342Note[] {
  const isWhole = closedByDisposal && disposals.length === 1;
  return disposals.flatMap((disposal): Form1342Note[] => {
    const part = isWhole
      ? ''
      : `חלק מהנכס, בעלות של ${formatForm1342Shekels(disposedCostById[disposal.id] ?? 0)}, `;
    const date = formatForm1342Date(disposal.disposal_date);
    switch (disposal.type) {
      case 'SALE':
        return [
          {
            code: FORM_1342_NOTE_CODES.SALE,
            text: `נמכר ${part}בתאריך ${date} בתמורה לסך של ${formatForm1342Shekels(Number(disposal.proceeds))}`,
          },
        ];
      case 'WRITE_OFF':
        return [{ code: FORM_1342_NOTE_CODES.WRITE_OFF, text: `נגרע ${part}בתאריך ${date}` }];
      default:
        return [];
    }
  });
}

/**
 * The `מ` note, "מחיר מקורי לפני קיזוז ₪X": the cost on the books before the year's cost refunds were
 * offset.
 *
 * X = col 4 + `reportYearRefundedCost`: the printed cost with the year's refunds added back, so that
 * X minus the refunds is the printed col 4. `reportYearRefundedCost` is the engine's whole-shekel
 * cost reduction, already in the local currency, also for a foreign-currency asset. The year's sales
 * and write-offs are not deducted (col 4 is before them), whichever came first in the year; they
 * have notes of their own. All of the year's refunds share one note.
 */
function costRefundNote(
  record: RoundedDepreciationReportAssetRecord,
  totalCost: number,
): Form1342Note | null {
  const refunded = record.reportYearRefundedCost ?? 0;
  if (refunded === 0) {
    return null;
  }
  return {
    code: FORM_1342_NOTE_CODES.COST_REFUND,
    text: `מחיר מקורי לפני קיזוז ${formatForm1342Shekels(totalCost + refunded)}`,
  };
}

/**
 * Why the claimed rate (col 6) differs from the statutory rate (col 5), as the form's instructions
 * for column 6 require; null when they match (compared at one decimal) or there is no claimed rate.
 * In order:
 * 1. activated during the year: part year, from the activation date;
 * 2. a sale, write-off or cost refund during the year: its own note explains it, nothing extra,
 *    except that a sold or written-off asset with nothing claimed and nothing left to depreciate was
 *    fully depreciated in earlier years;
 * 3. nothing left to depreciate after the year: depreciation completed this year, or fully
 *    depreciated in earlier years (nothing was claimed);
 * 4. a claimed rate below the statutory rate: a reduced rate;
 * 5. otherwise nothing: the difference comes from rounding the year's depreciation to whole
 *    shekels on a small cost.
 *
 * The engine's `claimedDepreciationRate` is also below the statutory rate in a part year and in the
 * final year, so the reduced-rate check comes after the checks that explain those.
 */
export function rateDifferenceReason(
  input: {
    statutoryRate: number;
    claimedRate: number | null;
    claimedDepreciationRate: number;
    activationDate: TimelessDateString;
    yearDepreciation: number;
    netValue: number;
    hasDisposals: boolean;
    hasCostRefunds: boolean;
  },
  year: number,
): string | null {
  const { statutoryRate, claimedRate } = input;
  if (claimedRate === null || roundToOneDecimal(claimedRate) === roundToOneDecimal(statutoryRate)) {
    return null;
  }
  if (getTimelessDateYear(input.activationDate) === year) {
    return `${FORM_1342_RATE_REASONS.PART_YEAR} (מ-${formatForm1342Date(input.activationDate)})`;
  }
  if (input.hasDisposals && input.yearDepreciation === 0 && input.netValue === 0) {
    return FORM_1342_RATE_REASONS.FULLY_DEPRECIATED;
  }
  if (input.hasDisposals || input.hasCostRefunds) {
    return null;
  }
  if (input.netValue === 0) {
    return input.yearDepreciation > 0
      ? FORM_1342_RATE_REASONS.DEPRECIATION_COMPLETED
      : FORM_1342_RATE_REASONS.FULLY_DEPRECIATED;
  }
  if (input.claimedDepreciationRate < statutoryRate) {
    return FORM_1342_RATE_REASONS.REDUCED_RATE;
  }
  return null;
}

/* -------------------------------------------- rows -------------------------------------------- */

const EMPTY_CELLS = {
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
} satisfies Partial<Form1342Row>;

type PresentedAmounts = Pick<Form1342Row, 'originalCost' | 'yearChanges'> & {
  totalDepreciableCost: number;
  yearDepreciation: number;
  pastAccumulatedDepreciation: number;
  totalDepreciation: number;
  netValue: number;
  /** col 6, in percent, unrounded; null without a cost */
  claimedRate: number | null;
};

/**
 * Columns 2–4 and 6–10 of an asset or total row. The year's sales and write-offs are presented
 * **gross**: the row shows the asset as if the part that left were still there, and column 11 says
 * what left and when. The report's year-end figures are after the disposals, so the cost and the
 * accumulated depreciation that left are added back. From the next year on they are gone from the
 * opening figures. The year's cost refunds stay **net**: they correct the cost.
 * - col 2: the opening cost (null when 0)
 * - col 4: the year-end cost plus the cost disposed of in the year
 * - col 3 = col 4 − col 2: additions minus the cost refunded (negative only for a refund)
 * - col 7: the year's depreciation, including the disposed parts up to their disposal dates
 * - col 9: the year-end accumulated depreciation plus what left with the disposed parts
 * - col 8 = col 9 − col 7: the accumulated depreciation at the start of the year, minus what the
 *   year's refunds reversed
 * - col 10 = col 4 − col 9
 * - col 6 = col 7 / col 4 × 100: null when there is no cost (fully refunded)
 *
 * A refund that counts from its own date can still give a negative col 8 (when it is above the book
 * value) and a col 6 above the statutory rate (the year's depreciation was on the higher cost).
 *
 * This is the one function that decides the presentation. Totals go through it too, and it only
 * adds and subtracts, so they are the sums of the printed rows.
 */
function presentAmounts(
  amounts: Pick<
    RoundedDepreciationReportSummaryRecord,
    | 'originalCost'
    | 'totalDepreciableCosts'
    | 'reportYearClaimedDepreciation'
    | 'totalDepreciation'
    | 'reportYearDisposedCost'
    | 'reportYearDisposedDepreciation'
  >,
): PresentedAmounts {
  const col2 = amounts.originalCost ?? 0;
  const col4 = amounts.totalDepreciableCosts + (amounts.reportYearDisposedCost ?? 0);
  const col7 = amounts.reportYearClaimedDepreciation;
  const col9 = amounts.totalDepreciation + (amounts.reportYearDisposedDepreciation ?? 0);
  return {
    originalCost: nullIfZero(col2),
    yearChanges: nullIfZero(col4 - col2),
    totalDepreciableCost: col4,
    claimedRate: col4 === 0 ? null : (col7 / col4) * 100,
    yearDepreciation: col7,
    pastAccumulatedDepreciation: col9 - col7,
    totalDepreciation: col9,
    netValue: col4 - col9,
  };
}

function assetRow(
  record: RoundedDepreciationReportAssetRecord,
  groupId: string,
  categoryNumber: number,
  year: number,
): Form1342Row {
  const { claimedRate, ...amounts } = presentAmounts(record);

  const disposals = eventsInYear(record.disposals, year);
  const costRefunds = eventsInYear(record.costRefunds, year);
  const refundNote = costRefundNote(record, amounts.totalDepreciableCost);
  const reason = rateDifferenceReason(
    {
      statutoryRate: record.statutoryDepreciationRate,
      claimedRate,
      claimedDepreciationRate: record.claimedDepreciationRate,
      activationDate: record.activationDate,
      yearDepreciation: amounts.yearDepreciation,
      netValue: amounts.netValue,
      hasDisposals: disposals.length > 0,
      hasCostRefunds: costRefunds.length > 0 || refundNote !== null,
    },
    year,
  );

  // Disposals by date, then the refund note, then the rate reason
  const notes: Form1342Note[] = [
    ...disposalNotes(disposals, record),
    ...(refundNote ? [refundNote] : []),
    ...(reason ? [{ code: null, text: reason }] : []),
  ];

  return {
    ...EMPTY_CELLS,
    ...amounts,
    id: `${groupId}-${record.id}`,
    kind: 'ASSET',
    label: null,
    categoryNumber,
    description: textOrNull(record.description),
    purchaseDate: record.purchaseDate,
    activationDate: record.activationDate,
    statutoryRate: record.statutoryDepreciationRate,
    claimedRate,
    notes,
  };
}

function totalRow(
  id: string,
  kind: 'CATEGORY_TOTAL' | 'GRAND_TOTAL',
  label: string,
  categoryNumber: number | null,
  summary: RoundedDepreciationReportSummaryRecord,
): Form1342Row {
  return {
    ...EMPTY_CELLS,
    // rates are not shown on total rows
    ...presentAmounts(summary),
    claimedRate: null,
    id,
    kind,
    label,
    categoryNumber,
    notes: [],
  };
}

/**
 * The row under the grand total in a year with a sale or write-off: the cost (col 4), accumulated
 * depreciation (col 9) and reduced cost (col 10) that left the books in the year. The grand total
 * minus this row is the year-end balance. Null when nothing left. Pass it the grand total's own
 * summary.
 */
function disposedRow(
  id: string,
  summary: RoundedDepreciationReportSummaryRecord,
): Form1342Row | null {
  const cost = summary.reportYearDisposedCost ?? 0;
  if (cost === 0) {
    return null;
  }
  const depreciation = summary.reportYearDisposedDepreciation ?? 0;
  return {
    ...EMPTY_CELLS,
    id,
    kind: 'DISPOSED',
    label: DISPOSED_LABEL,
    categoryNumber: null,
    totalDepreciableCost: cost,
    totalDepreciation: depreciation,
    netValue: cost - depreciation,
    notes: [],
  };
}

/**
 * Per category with assets: its heading, its asset rows and its total; then the grand total, and
 * under it what the year's sales and write-offs removed, if there were any.
 * Categories without asset rows are left off, and the group numbers run 1..N over the categories
 * printed.
 */
function buildRows(report: RoundedDepreciationReportData): Form1342Row[] {
  const rows: Form1342Row[] = [];
  const printedCategories = report.categories.filter(group => group.records.length > 0);
  for (const [index, group] of printedCategories.entries()) {
    const categoryNumber = index + 1;
    const name = group.category.name;
    rows.push({
      ...EMPTY_CELLS,
      id: `${group.id}-header`,
      kind: 'CATEGORY_HEADER',
      label: `קבוצה ${categoryNumber} - ${name}`,
      categoryNumber,
      statutoryRate: Number(group.category.percentage),
      notes: [],
    });
    for (const record of group.records) {
      rows.push(assetRow(record, group.id, categoryNumber, report.year));
    }
    rows.push(
      totalRow(
        `${group.id}-total`,
        'CATEGORY_TOTAL',
        `סה"כ לקבוצה ${name}`,
        categoryNumber,
        group.summary,
      ),
    );
  }
  rows.push(
    totalRow(`${report.id}-grand-total`, 'GRAND_TOTAL', GRAND_TOTAL_LABEL, null, report.summary),
  );
  const disposed = disposedRow(`${report.id}-disposed`, report.summary);
  if (disposed) {
    rows.push(disposed);
  }
  return rows;
}

/* ------------------------------------------- footer ------------------------------------------- */

export function buildForm1342Representative(
  name?: string | null,
  license?: string | null,
): Form1342Representative {
  const representativeName = textOrNull(name);
  const representativeLicense = textOrNull(license);
  let line: string | null = null;
  if (representativeName) {
    line = `${FORM_1342_TEXTS.representativeLabel} רו"ח ${representativeName}`;
    if (representativeLicense) {
      line += ` מ.ר. ${representativeLicense}`;
    }
  }
  return { name: representativeName, license: representativeLicense, line };
}

function buildFooter(business: Form1342BusinessInput, generatedAt: Date): Form1342Footer {
  const generatedDate = formatForm1342Date(instantToTimelessDate(generatedAt, TENANT_TIMEZONE));
  const generatedTime = formatJerusalemTime(generatedAt);
  return {
    instructionsHeading: FORM_1342_INSTRUCTIONS_HEADING,
    instructions: FORM_1342_INSTRUCTIONS,
    notesKeyHeading: FORM_1342_NOTES_KEY_HEADING,
    notesKey: FORM_1342_NOTES_KEY,
    representative: buildForm1342Representative(
      business.taxRepresentativeName,
      business.taxRepresentativeLicense,
    ),
    generatedAt: new Date(generatedAt.getTime()),
    generatedDate,
    generatedTime,
    generatedDateLabel: GENERATED_DATE_LABEL,
    generatedTimeLabel: GENERATED_TIME_LABEL,
    generatedBy: GENERATED_BY,
    generatedLine: `${GENERATED_DATE_LABEL} ${generatedDate} ${GENERATED_TIME_LABEL} ${generatedTime} ${GENERATED_BY}`,
  };
}

/* -------------------------------------------- form -------------------------------------------- */

/**
 * Builds the form 1342 model from the rounded depreciation report (see `roundDepreciationReport`),
 * the admin business's details and the time the form is produced. Pure: no DB access.
 */
export function buildForm1342(
  report: RoundedDepreciationReportData,
  business: Form1342BusinessInput,
  generatedAt: Date,
): Form1342 {
  const rows = buildRows(report);
  return {
    texts: FORM_1342_TEXTS,
    columns: FORM_1342_COLUMNS,
    header: {
      taxFileNumber: textOrNull(business.governmentId),
      name: textOrNull(business.hebrewName) ?? business.name,
      taxYear: report.year,
      assessingOffice: textOrNull(business.taxAssessingOffice),
    },
    rows,
    totalYearDepreciation: report.summary.reportYearClaimedDepreciation,
    footer: buildFooter(business, generatedAt),
  };
}
