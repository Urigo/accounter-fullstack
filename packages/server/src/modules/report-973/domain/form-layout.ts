import { issue, type Form973Issue } from './rules.js';
import {
  PART_B_COLUMNS,
  PART_B_ROWS,
  PART_C_KINDS,
  PART_D_COLUMNS,
  PART_D_ROW_25_COLUMNS,
  PART_E_COLUMNS,
  PART_E_ROWS,
  PART_F_COLUMNS,
  PART_F_ROWS,
  type BenefitedAssetKind,
  type Form973Part,
  type PartBCellId,
  type PartBColumn,
  type PartBRow,
  type PartBYearColumn,
  type PartDColumn,
  type PartDGridRow,
  type PartDRow,
  type PartECellId,
  type PartEColumn,
  type PartERow,
  type PartFCellId,
  type PartFColumn,
  type PartFRow,
} from './types.js';

/**
 * The layout of form 973, versioned.
 *
 * The form on gov.il is "מעודכן ל-10.2021". A layout lists every cell with a **stable ID**, the
 * Hebrew label exactly as the form prints it, and the footnote number the form attaches to it. IDs
 * never change between versions: a newer form version adds or relabels cells, it does not renumber
 * the old ones, so stored overrides keep working. Check gov.il for a newer version before each
 * filing season (docs/form-973/knowledge.md §6) and add it here.
 */
export type Form973LayoutVersion = '2021-10';

/** How a cell prints and what it may hold. */
export type CellKind =
  /** Free text. */
  | 'text'
  /** A `dd/mm/yyyy` date. */
  | 'date'
  /** A whole or decimal number. */
  | 'number'
  /** A percentage: 12.5 means 12.5%. */
  | 'percent'
  /** One selected option, by its Hebrew label (for example "כן" / "לא"). */
  | 'choice'
  /** One box: `CHECKBOX_CHECKED` or `CHECKBOX_UNCHECKED`. */
  | 'checkbox'
  /** Filled by hand on the printed form (signature, stamp). */
  | 'manual';

export const CHECKBOX_CHECKED = '☑';
export const CHECKBOX_UNCHECKED = '☐';

/** The Hebrew choices of the yes/no fields. */
export const CHOICE_YES = 'כן';
export const CHOICE_NO = 'לא';
export const CHOICE_REQUESTED = 'הוגשה בקשה';

export interface CellDefinition {
  id: string;
  part: Form973Part;
  /** The label as the form prints it. */
  label: string;
  /** The form's footnote number, when the label carries one. */
  footnote?: number;
  kind: CellKind;
  /**
   * The Hebrew labels of a `choice` cell. A `number` or `percent` cell may list texts it can print
   * instead of a number (Part B rows 12 and 15): an override may then be a number or one of them.
   */
  options?: readonly string[];
  /** The unit of a number the form does not print in the label (`NIS_BILLIONS`). */
  unit?: string;
}

// ---------------------------------------------------------------------------------------------
// Cell IDs
// ---------------------------------------------------------------------------------------------

/** Part A cell IDs. The `fN` segment is the footnote number of the field. */
export const PART_A_CELLS = {
  /** The title: "לשנת המס ____" */
  taxYear: 'A.taxYear',
  companyName: 'A.companyName',
  fileNumber: 'A.fileNumber',
  address: 'A.address',
  assessingOffice: 'A.assessingOffice',
  incorporationDate: 'A.incorporationDate',
  /** (2) ☐ אז״פ א׳ */
  areaA: 'A.f2.areaA',
  /** (2) ☐ אזור אחר */
  otherArea: 'A.f2.other',
  /** (3) ☐ כן / ☐ הוגשה בקשה / ☐ לא */
  approvalStatus: 'A.f3.status',
  /** (3) the authority that issued the approval */
  approvalAuthority: 'A.f3.authority',
  /** (4) ☐ כן / ☐ לא */
  vcStatus: 'A.f4.status',
  /** (4) "כן, בשנת ____" */
  vcYear: 'A.f4.year',
  /** (5) ☐ ישיר */
  competitiveDirect: 'A.f5.direct',
  /** (5) ☐ עקיף */
  competitiveIndirect: 'A.f5.indirect',
  /** (6) ☐ כן / ☐ לא */
  spteStatus: 'A.f6.status',
  /** (6) "כן, הכנסות הקבוצה ____" (NIS billions) */
  groupRevenue: 'A.f6.groupRevenue',
  /** (7) ☐ כן / ☐ לא */
  regulation10: 'A.f7.status',
} as const;

export type PartACellId = (typeof PART_A_CELLS)[keyof typeof PART_A_CELLS];

/** The ID of a Part B cell: row (10) to (17) and column. */
export function partBCellId(row: PartBRow, column: PartBColumn): PartBCellId {
  return `B.r${row}.${column}`;
}

/** The ID of a Part E cell: row (31) to (34) and column. */
export function partECellId(row: PartERow, column: PartEColumn): PartECellId {
  return `E.r${row}.${column}`;
}

/** The ID of a Part F cell: row (35) to (38) and a rate column. */
export function partFCellId(row: PartFRow, column: PartFColumn): PartFCellId {
  return `F.r${row}.${column}`;
}

/** The ID of the total cell of a Part F column. */
export function partFTotalCellId(column: PartFColumn): `F.total.${PartFColumn}` {
  return `F.total.${column}`;
}

/** The Part C box key used in cell IDs: `PLANT_BREEDERS_RIGHT` is `plantBreedersRight`. */
const PART_C_KEYS: Readonly<Record<BenefitedAssetKind, string>> = {
  PATENT: 'patent',
  SOFTWARE: 'software',
  PLANT_BREEDERS_RIGHT: 'plantBreedersRight',
  OTHER_KNOWHOW: 'otherKnowhow',
};

/** The ID of the checkbox of a Part C box: `C.f18.software`. */
export function partCBoxCellId(kind: BenefitedAssetKind): string {
  return `C.f18.${PART_C_KEYS[kind]}`;
}

/** The ID of the description text of a Part C box: `C.f18.software.description`. */
export function partCDescriptionCellId(kind: BenefitedAssetKind): string {
  return `C.f18.${PART_C_KEYS[kind]}.description`;
}

/** The footnote the form attaches to field 18, the benefited intangible asset. */
export const PART_C_FOOTNOTE = 18;

/** The declaration cell IDs. */
export const DECLARATION_CELLS = {
  date: 'DECLARATION.date',
  name: 'DECLARATION.name',
  role: 'DECLARATION.role',
  signature: 'DECLARATION.signature',
  stamp: 'DECLARATION.stamp',
} as const;

// ---------------------------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------------------------

/** Part B row labels (the footnote number of a row is its row number). */
export const PART_B_ROW_LABELS: Readonly<Record<PartBRow, string>> = {
  10: 'הכנסות החברה',
  11: 'הוצאות מו״פ',
  12: 'שיעור הוצאות המו״פ',
  13: 'סך העובדים בחברה',
  14: 'עובדי מו״פ',
  15: 'שיעור עובדי המו״פ',
  16: 'שיעור הגידול בעובדים',
  17: 'שיעור הגידול בהכנסות',
};

/**
 * Part B column labels. The form prints the years themselves; the layout is static, so a year
 * column is named by its distance from the tax year (`PART_B_YEAR_OFFSETS` has the distance).
 */
export const PART_B_COLUMN_LABELS: Readonly<Record<PartBColumn, string>> = {
  yMinus4: 'שנת המס פחות 4',
  yMinus3: 'שנת המס פחות 3',
  yMinus2: 'שנת המס פחות 2',
  yMinus1: 'שנת המס פחות 1',
  year: 'שנת המס',
  avg: 'ממוצע',
};

/** The distance of each Part B year column from the tax year: `yMinus3` is the tax year minus 3. */
export const PART_B_YEAR_OFFSETS: Readonly<Record<PartBYearColumn, number>> = {
  yMinus4: -4,
  yMinus3: -3,
  yMinus2: -2,
  yMinus1: -1,
  year: 0,
};

/** The text of row (12) when the R&D expenses exceed NIS 75 million in each of the three years. */
export const PART_B_OVER_75 = 'מעל 75';

/** The text of row (15) when the enterprise has at least 200 R&D employees. */
export const PART_B_OVER_200 = 'מעל 200';

/**
 * The cells of Part B the form leaves open, per row (docs/form-973/knowledge.md §3, "Part B"). The
 * form crosses out every other cell of the grid:
 *
 * | Row | Open columns                       |
 * | --- | ---------------------------------- |
 * | 10  | Y-4 to Y and the average           |
 * | 11  | Y-4 to Y-1 and the average (Y is crossed out) |
 * | 12  | the average                        |
 * | 13  | Y-4 to Y (the average is crossed out) |
 * | 14  | Y                                  |
 * | 15  | Y                                  |
 * | 16  | Y-3 to Y-1 and the average         |
 * | 17  | Y-3 to Y-1 and the average         |
 */
export const PART_B_FORM_COLUMNS: Readonly<Record<PartBRow, readonly PartBColumn[]>> = {
  10: ['yMinus4', 'yMinus3', 'yMinus2', 'yMinus1', 'year', 'avg'],
  11: ['yMinus4', 'yMinus3', 'yMinus2', 'yMinus1', 'avg'],
  12: ['avg'],
  13: ['yMinus4', 'yMinus3', 'yMinus2', 'yMinus1', 'year'],
  14: ['year'],
  15: ['year'],
  16: ['yMinus3', 'yMinus2', 'yMinus1', 'avg'],
  17: ['yMinus3', 'yMinus2', 'yMinus1', 'avg'],
};

/** The form leaves this Part B cell open (the matrix above). */
export function isPartBCellOpen(row: PartBRow, column: PartBColumn): boolean {
  return PART_B_FORM_COLUMNS[row].includes(column);
}

/**
 * The IDs of the Part B cells the form crosses out, in print order. They are not part of the
 * layout (nothing is computed or overridden there); a client draws them as crossed.
 */
export const PART_B_CROSSED_CELLS: readonly PartBCellId[] = PART_B_ROWS.flatMap(row =>
  PART_B_COLUMNS.filter(column => !isPartBCellOpen(row, column)).map(column =>
    partBCellId(row, column),
  ),
);

/** Part E row labels (the form prints the footnote number before the label). */
export const PART_E_ROW_LABELS: Readonly<Record<PartERow, string>> = {
  31: 'מספר עובדים בישראל',
  32: 'מספר עובדים בקבוצה',
  33: 'שכר עובדים בישראל',
  34: 'שכר עובדים בקבוצה',
};

/** Part E column labels; the footnote number is in `PART_E_COLUMN_FOOTNOTES`. */
export const PART_E_COLUMN_LABELS: Readonly<Record<PartEColumn, string>> = {
  baseline: 'ממוצע שנתיים',
  year: 'שנת המס',
  changeAmount: 'סכום השינוי',
  changeRate: 'שיעור השינוי',
};

export const PART_E_COLUMN_FOOTNOTES: Readonly<Partial<Record<PartEColumn, number>>> = {
  baseline: 28,
  changeAmount: 29,
  changeRate: 30,
};

/** Part F row labels. */
export const PART_F_ROW_LABELS: Readonly<Record<PartFRow, string>> = {
  35: 'הכנסה טכנולוגית מועדפת חייבת',
  36: 'הכנסה חייבת מועדפת לרבות המיוחסת לייצור',
  37: 'הכנסה חייבת מנכס שיווקי',
  38: 'הכנסה חייבת אחרת',
};

export const PART_F_TOTAL_LABEL = 'סה״כ';

/** Part F column labels. */
export const PART_F_COLUMN_LABELS: Readonly<Record<PartFColumn, string>> = {
  c5: '5%',
  c6: '6%',
  c7_5: '7.5%',
  c8: '8%',
  c12: '12%',
  c16: '16%',
  corp: 'מס חברות',
};

/** The tax rate (percent) of a rate column; `null` for the regular corporate rate column. */
export const PART_F_COLUMN_RATES: Readonly<Record<PartFColumn, number | null>> = {
  c5: 5,
  c6: 6,
  c7_5: 7.5,
  c8: 8,
  c12: 12,
  c16: 16,
  corp: null,
};

/** Part C box labels, as the form prints them. */
export const PART_C_BOX_LABELS: Readonly<Record<BenefitedAssetKind, string>> = {
  PATENT: 'זכות לפי חוק הפטנטים',
  SOFTWARE: 'תוכנת מחשב',
  PLANT_BREEDERS_RIGHT: 'זכות לפי חוק זכות מטפחים',
  OTHER_KNOWHOW: 'ידע אחר',
};

/** The label of the free text next to each Part C box. */
export const PART_C_DESCRIPTION_LABEL = 'תיאור הנכס / המוצר / קבוצת המוצרים';

/** Part titles, as the form prints them. */
export const PART_TITLES: Readonly<Record<Form973Part, string>> = {
  A: 'חלק א',
  B: 'חלק ב',
  C: 'חלק ג',
  D: 'חלק ד',
  E: 'חלק ה',
  F: 'חלק ו',
  DECLARATION: 'הצהרה',
};

// ---------------------------------------------------------------------------------------------
// The layout
// ---------------------------------------------------------------------------------------------

export interface Form973Layout {
  version: Form973LayoutVersion;
  /** The "updated to" date printed on the template. */
  templateDate: string;
  /** The title, with the footnote (1) marker the form prints in it. */
  title: string;
  titleFootnote: number;
  /**
   * The Part B, Part E and Part F section headings. TO CONFIRM: the Part B heading is written from
   * the footnote text, not copied from the printed form.
   */
  partBHeading: string;
  /** The footnote the form attaches to the Part B title: Part B is for technological enterprises. */
  partBFootnote: number;
  partEHeading: string;
  partFHeading: string;
  /** The cells of Parts A, B, C, E, F and the declaration. Part D is added with stage 2. */
  cells: readonly CellDefinition[];
}

const PART_A_DEFINITIONS: readonly CellDefinition[] = [
  { id: PART_A_CELLS.taxYear, part: 'A', label: 'לשנת המס', kind: 'number' },
  { id: PART_A_CELLS.companyName, part: 'A', label: 'שם החברה/השותפות', kind: 'text' },
  { id: PART_A_CELLS.fileNumber, part: 'A', label: 'מספר תיק', kind: 'text' },
  { id: PART_A_CELLS.address, part: 'A', label: 'כתובת', kind: 'text' },
  { id: PART_A_CELLS.assessingOffice, part: 'A', label: 'משרד השומה', kind: 'text' },
  { id: PART_A_CELLS.incorporationDate, part: 'A', label: 'תאריך התאגדות', kind: 'date' },
  {
    id: PART_A_CELLS.areaA,
    part: 'A',
    label: 'מקום פעילות: אז״פ א׳',
    footnote: 2,
    kind: 'checkbox',
  },
  {
    id: PART_A_CELLS.otherArea,
    part: 'A',
    label: 'מקום פעילות: אזור אחר',
    footnote: 2,
    kind: 'checkbox',
  },
  {
    id: PART_A_CELLS.approvalStatus,
    part: 'A',
    label: 'התקבל אישור בגין המפעל',
    footnote: 3,
    kind: 'choice',
    options: [CHOICE_YES, CHOICE_REQUESTED, CHOICE_NO],
  },
  {
    id: PART_A_CELLS.approvalAuthority,
    part: 'A',
    label: 'רשות המסים/הרשות להשקעות/הרשות לחדשנות/אישור מנהלים',
    footnote: 3,
    kind: 'text',
  },
  {
    id: PART_A_CELLS.vcStatus,
    part: 'A',
    label: 'השקעה של קרן הון סיכון',
    footnote: 4,
    kind: 'choice',
    options: [CHOICE_YES, CHOICE_NO],
  },
  { id: PART_A_CELLS.vcYear, part: 'A', label: 'כן, בשנת', footnote: 4, kind: 'number' },
  {
    id: PART_A_CELLS.competitiveDirect,
    part: 'A',
    label: 'מפעל בר תחרות: ישיר',
    footnote: 5,
    kind: 'checkbox',
  },
  {
    id: PART_A_CELLS.competitiveIndirect,
    part: 'A',
    label: 'מפעל בר תחרות: עקיף',
    footnote: 5,
    kind: 'checkbox',
  },
  {
    id: PART_A_CELLS.spteStatus,
    part: 'A',
    label: 'מפעל טכנולוגי מועדף מיוחד',
    footnote: 6,
    kind: 'choice',
    options: [CHOICE_YES, CHOICE_NO],
  },
  {
    id: PART_A_CELLS.groupRevenue,
    part: 'A',
    label: 'כן, הכנסות הקבוצה',
    footnote: 6,
    kind: 'number',
    unit: 'NIS_BILLIONS',
  },
  {
    id: PART_A_CELLS.regulation10,
    part: 'A',
    label: 'יישום תקנה 10 (הוראת השעה)',
    footnote: 7,
    kind: 'choice',
    options: [CHOICE_YES, CHOICE_NO],
  },
];

const PART_B_ROW_KINDS: Readonly<Record<PartBRow, CellKind>> = {
  10: 'number',
  11: 'number',
  12: 'percent',
  13: 'number',
  14: 'number',
  15: 'percent',
  16: 'percent',
  17: 'percent',
};

/** The cells of Part B that may print a text instead of a number: rows (12) and (15). */
const PART_B_TEXT_OPTIONS: Readonly<Partial<Record<PartBRow, readonly string[]>>> = {
  12: [PART_B_OVER_75],
  15: [PART_B_OVER_200],
};

const PART_B_DEFINITIONS: readonly CellDefinition[] = PART_B_ROWS.flatMap(row =>
  PART_B_FORM_COLUMNS[row].map((column): CellDefinition => {
    const options = PART_B_TEXT_OPTIONS[row];
    return {
      id: partBCellId(row, column),
      part: 'B',
      label: `${PART_B_ROW_LABELS[row]}: ${PART_B_COLUMN_LABELS[column]}`,
      footnote: row,
      kind: PART_B_ROW_KINDS[row],
      ...(options === undefined ? {} : { options }),
    };
  }),
);

const PART_E_DEFINITIONS: readonly CellDefinition[] = PART_E_ROWS.flatMap(row =>
  PART_E_COLUMNS.map((column): CellDefinition => ({
    id: partECellId(row, column),
    part: 'E',
    label: `${PART_E_ROW_LABELS[row]}: ${PART_E_COLUMN_LABELS[column]}`,
    footnote: row,
    kind: column === 'changeRate' ? 'percent' : 'number',
  })),
);

const PART_F_DEFINITIONS: readonly CellDefinition[] = [
  ...PART_F_ROWS.flatMap(row =>
    PART_F_COLUMNS.map((column): CellDefinition => ({
      id: partFCellId(row, column),
      part: 'F',
      label: `${PART_F_ROW_LABELS[row]}: ${PART_F_COLUMN_LABELS[column]}`,
      footnote: row,
      kind: 'number',
    })),
  ),
  ...PART_F_COLUMNS.map((column): CellDefinition => ({
    id: partFTotalCellId(column),
    part: 'F',
    label: `${PART_F_TOTAL_LABEL}: ${PART_F_COLUMN_LABELS[column]}`,
    kind: 'number',
  })),
];

const PART_C_DEFINITIONS: readonly CellDefinition[] = PART_C_KINDS.flatMap(
  (kind): CellDefinition[] => [
    {
      id: partCBoxCellId(kind),
      part: 'C',
      label: PART_C_BOX_LABELS[kind],
      footnote: PART_C_FOOTNOTE,
      kind: 'checkbox',
    },
    {
      id: partCDescriptionCellId(kind),
      part: 'C',
      label: `${PART_C_BOX_LABELS[kind]}: ${PART_C_DESCRIPTION_LABEL}`,
      footnote: PART_C_FOOTNOTE,
      kind: 'text',
    },
  ],
);

// ---------------------------------------------------------------------------------------------
// Part D (stage 2, PR 14)
// ---------------------------------------------------------------------------------------------

/**
 * The ID of a Part D cell of the six-column grid (rows 20 to 26): `D.r22.abroadQualifying`,
 * `D.r26.totalNonQualifying`. The footnote of every Part D cell is its row number, as in Part E and
 * F. Row 25 has the three qualifying columns only (`PART_D_ROW_25_COLUMNS`).
 */
export function partDCellId(row: PartDGridRow, column: PartDColumn): string {
  return `D.r${row}.${column}`;
}

/** The ID of the nexus ratio, row 27, which the form fills in one merged cell over both total columns. */
export const PART_D_RATIO_CELL = 'D.r27.total';

/**
 * Cells of Part D that the form crosses out and that the layout therefore does not have: the
 * non-qualifying cells of row 25, and the Israel and abroad cells of row 27 (its one cell spans the
 * total columns). A renderer draws them crossed, as for Part F.
 */
export const PART_D_CROSSED_CELLS: readonly string[] = [
  'D.r25.israelNonQualifying',
  'D.r25.abroadNonQualifying',
  'D.r25.totalNonQualifying',
  'D.r27.israel',
  'D.r27.abroad',
];

/** Part D row labels, as the form prints them. */
export const PART_D_ROW_LABELS: Readonly<Record<PartDRow, string>> = {
  20: 'הוצאו במישרין על-ידי המפעל',
  21: 'רכישת ידע',
  22: 'קבלני משנה קשורים',
  23: 'קבלני משנה לא קשורים',
  24: 'מעסיק משאיל',
  25: 'סה״כ הוצאות מו״פ מוכרות',
  26: 'סה״כ הוצאות מו״פ',
  27: 'יחס הוצאות מו״פ',
};

/** Part D column labels: the place of the R&D, then whether it is qualifying (מוכרות). */
export const PART_D_COLUMN_LABELS: Readonly<Record<PartDColumn, string>> = {
  israelQualifying: 'בישראל: מוכרות',
  israelNonQualifying: 'בישראל: לא מוכרות',
  abroadQualifying: 'מחוץ לישראל: מוכרות',
  abroadNonQualifying: 'מחוץ לישראל: לא מוכרות',
  totalQualifying: 'סה״כ: מוכרות',
  totalNonQualifying: 'סה״כ: לא מוכרות',
};

const PART_D_DEFINITIONS: readonly CellDefinition[] = [
  ...([20, 21, 22, 23, 24, 25, 26] as const).flatMap(row =>
    (row === 25 ? PART_D_ROW_25_COLUMNS : PART_D_COLUMNS).map((column): CellDefinition => ({
      id: partDCellId(row, column),
      part: 'D',
      label: `${PART_D_ROW_LABELS[row]}: ${PART_D_COLUMN_LABELS[column]}`,
      footnote: row,
      kind: 'number',
    })),
  ),
  {
    id: PART_D_RATIO_CELL,
    part: 'D',
    label: PART_D_ROW_LABELS[27],
    footnote: 27,
    kind: 'percent',
  },
];

const DECLARATION_DEFINITIONS: readonly CellDefinition[] = [
  { id: DECLARATION_CELLS.date, part: 'DECLARATION', label: 'תאריך', kind: 'date' },
  { id: DECLARATION_CELLS.name, part: 'DECLARATION', label: 'שם', kind: 'text' },
  { id: DECLARATION_CELLS.role, part: 'DECLARATION', label: 'תפקיד', kind: 'text' },
  { id: DECLARATION_CELLS.signature, part: 'DECLARATION', label: 'חתימה', kind: 'manual' },
  { id: DECLARATION_CELLS.stamp, part: 'DECLARATION', label: 'חותמת', kind: 'manual' },
];

/** The form as updated to 10.2021, the version on gov.il at the time of writing. */
export const FORM_LAYOUT_2021_10: Form973Layout = {
  version: '2021-10',
  templateDate: '10.2021',
  title: 'הודעה שנתית למפעל טכנולוגי / מועדף לשנת המס',
  titleFootnote: 1,
  partBHeading: 'תנאי הזכאות של מפעל טכנולוגי',
  partBFootnote: 8,
  partEHeading: 'היקף פעילות',
  partFHeading: 'שיעור מס החל על הכנסות החברה המועדפת',
  cells: [
    ...PART_A_DEFINITIONS,
    ...PART_B_DEFINITIONS,
    ...PART_E_DEFINITIONS,
    ...PART_F_DEFINITIONS,
    ...PART_C_DEFINITIONS,
    ...PART_D_DEFINITIONS,
    ...DECLARATION_DEFINITIONS,
  ],
};

export const FORM_LAYOUTS: Readonly<Record<Form973LayoutVersion, Form973Layout>> = {
  '2021-10': FORM_LAYOUT_2021_10,
};

/**
 * The layout version that applies to each tax year the report supports. The 10.2021 template is
 * the only one published; it is used from the first benefit year of the 2017 amendment (the
 * regulations took effect 1.1.2017) on. TO CONFIRM each filing season: a new template means a new
 * version here, and the years it covers move to it.
 */
export const FORM_VERSION_BY_TAX_YEAR: Readonly<Record<number, Form973LayoutVersion>> = {
  2017: '2021-10',
  2018: '2021-10',
  2019: '2021-10',
  2020: '2021-10',
  2021: '2021-10',
  2022: '2021-10',
  2023: '2021-10',
  2024: '2021-10',
  2025: '2021-10',
  2026: '2021-10',
};

/** The layout of a tax year, or an `unknownYear` issue when the year has no supported version. */
export function resolveFormLayout(
  taxYear: number,
): { layout: Form973Layout; issues: [] } | { layout: null; issues: [Form973Issue] } {
  const version = Object.hasOwn(FORM_VERSION_BY_TAX_YEAR, taxYear)
    ? FORM_VERSION_BY_TAX_YEAR[taxYear]
    : undefined;
  if (version === undefined) {
    return {
      layout: null,
      issues: [
        issue(
          '973.version.unknownYear',
          `Form 973 has no supported layout version for tax year ${taxYear}.`,
        ),
      ],
    };
  }
  return { layout: FORM_LAYOUTS[version], issues: [] };
}

/** The definition of a cell in a layout; `undefined` for an ID the layout does not have. */
export function findCellDefinition(layout: Form973Layout, id: string): CellDefinition | undefined {
  return layout.cells.find(cell => cell.id === id);
}
