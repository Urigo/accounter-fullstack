import { issue, type Form973Issue } from './rules.js';
import {
  PART_E_COLUMNS,
  PART_E_ROWS,
  PART_F_COLUMNS,
  PART_F_ROWS,
  type Form973Part,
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
  /** The Hebrew labels of a `choice` cell. */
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
  /** The Part E and Part F section headings. */
  partEHeading: string;
  partFHeading: string;
  /** The cells of Parts A, E, F and the declaration. Parts B to D are added with stage 2. */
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
  partEHeading: 'היקף פעילות',
  partFHeading: 'שיעור מס החל על הכנסות החברה המועדפת',
  cells: [
    ...PART_A_DEFINITIONS,
    ...PART_E_DEFINITIONS,
    ...PART_F_DEFINITIONS,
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
