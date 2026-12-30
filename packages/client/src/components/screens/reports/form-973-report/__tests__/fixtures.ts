import type { Report973_report$key } from '../../../../../relay/__generated__/Report973_report.graphql.js';

/**
 * Synthetic form 973 reports for the tests: an invented company with round numbers. The cell IDs,
 * kinds and labels follow the server's layout (form 973 updated to 10.2021).
 */

export type SheetData = Report973_report$key;

type CellFields = {
  cellId: string;
  label: string;
  kind: string;
  options: string[] | null;
  unit: string | null;
  numberValue: number | null;
  textValue: string | null;
  source: string;
  computedNumberValue: number | null;
  computedTextValue: string | null;
};

const YES = 'כן';
const NO = 'לא';
const REQUESTED = 'הוגשה בקשה';

function blank(
  cellId: string,
  label: string,
  kind: string,
  extra: Partial<CellFields> = {},
): CellFields {
  return {
    cellId,
    label,
    kind,
    options: null,
    unit: null,
    numberValue: null,
    textValue: null,
    source: 'COMPUTED',
    computedNumberValue: null,
    computedTextValue: null,
    ...extra,
  };
}

const PART_A: CellFields[] = [
  blank('A.taxYear', 'לשנת המס', 'NUMBER'),
  blank('A.companyName', 'שם החברה/השותפות', 'TEXT'),
  blank('A.fileNumber', 'מספר תיק', 'TEXT'),
  blank('A.address', 'כתובת', 'TEXT'),
  blank('A.assessingOffice', 'משרד השומה', 'TEXT'),
  blank('A.incorporationDate', 'תאריך התאגדות', 'DATE'),
  blank('A.f2.areaA', 'מקום פעילות: אז״פ א׳', 'CHECKBOX'),
  blank('A.f2.other', 'מקום פעילות: אזור אחר', 'CHECKBOX'),
  blank('A.f3.status', 'התקבל אישור בגין המפעל', 'CHOICE', { options: [YES, REQUESTED, NO] }),
  blank('A.f3.authority', 'רשות המסים/הרשות להשקעות/הרשות לחדשנות/אישור מנהלים', 'TEXT'),
  blank('A.f4.status', 'השקעה של קרן הון סיכון', 'CHOICE', { options: [YES, NO] }),
  blank('A.f4.year', 'כן, בשנת', 'NUMBER'),
  blank('A.f5.direct', 'מפעל בר תחרות: ישיר', 'CHECKBOX'),
  blank('A.f5.indirect', 'מפעל בר תחרות: עקיף', 'CHECKBOX'),
  blank('A.f6.status', 'מפעל טכנולוגי מועדף מיוחד', 'CHOICE', { options: [YES, NO] }),
  blank('A.f6.groupRevenue', 'כן, הכנסות הקבוצה', 'NUMBER', { unit: 'NIS_BILLIONS' }),
  blank('A.f7.status', 'יישום תקנה 10 (הוראת השעה)', 'CHOICE', { options: [YES, NO] }),
];

const E_ROWS = [31, 32, 33, 34];
const E_COLUMNS = ['baseline', 'year', 'changeAmount', 'changeRate'];
const PART_E: CellFields[] = E_ROWS.flatMap(row =>
  E_COLUMNS.map(column =>
    blank(
      `E.r${row}.${column}`,
      `row ${row} ${column}`,
      column === 'changeRate' ? 'PERCENT' : 'NUMBER',
    ),
  ),
);

const E_ROW_LABELS: Record<number, string> = {
  31: 'מספר עובדים בישראל',
  32: 'מספר עובדים בקבוצה',
  33: 'שכר עובדים בישראל',
  34: 'שכר עובדים בקבוצה',
};

const F_ROWS = [35, 36, 37, 38];
export const F_COLUMNS = ['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16', 'corp'];
const F_COLUMN_LABELS: Record<string, string> = {
  c5: '5%',
  c6: '6%',
  c7_5: '7.5%',
  c8: '8%',
  c12: '12%',
  c16: '16%',
  corp: 'מס חברות',
};

/** The paper form's matrix: the columns each Part F row leaves open (it crosses out the others) */
export const FORM_MATRIX: Record<number, string[]> = {
  35: ['C6', 'C7_5', 'C12'],
  36: ['C5', 'C7_5', 'C8', 'C16', 'CORP'],
  37: ['CORP'],
  38: ['CORP'],
};

/** Every cell of the matrix, blank, then the column totals: as the server sends Part F */
const PART_F: CellFields[] = [
  ...F_ROWS.flatMap(row =>
    FORM_MATRIX[row].map(column =>
      blank(`F.r${row}.${column.toLowerCase()}`, `row ${row} ${column.toLowerCase()}`, 'NUMBER'),
    ),
  ),
  ...F_COLUMNS.map(column => blank(`F.total.${column}`, `total ${column}`, 'NUMBER')),
];

const DECLARATION: CellFields[] = [
  blank('DECLARATION.date', 'תאריך', 'DATE'),
  blank('DECLARATION.name', 'שם', 'TEXT'),
  blank('DECLARATION.role', 'תפקיד', 'TEXT'),
  blank('DECLARATION.signature', 'חתימה', 'MANUAL'),
  blank('DECLARATION.stamp', 'חותמת', 'MANUAL'),
];

// ---------------------------------------------------------------------------------------------
// Parts B, C and D of a technological enterprise
// ---------------------------------------------------------------------------------------------

const B_COLUMNS = ['yMinus4', 'yMinus3', 'yMinus2', 'yMinus1', 'year', 'avg'];
const B_COLUMN_ENUMS = ['Y_MINUS_4', 'Y_MINUS_3', 'Y_MINUS_2', 'Y_MINUS_1', 'YEAR', 'AVG'];
const B_ROW_LABELS: Record<number, string> = {
  10: 'הכנסות החברה',
  11: 'הוצאות מו״פ',
  12: 'שיעור הוצאות המו״פ',
  13: 'סך העובדים בחברה',
  14: 'עובדי מו״פ',
  15: 'שיעור עובדי המו״פ',
  16: 'שיעור הגידול בעובדים',
  17: 'שיעור הגידול בהכנסות',
};
/** The columns the paper form leaves open per row of Part B (the rest is crossed out) */
export const B_FORM_COLUMNS: Record<number, string[]> = {
  10: B_COLUMNS,
  11: ['yMinus4', 'yMinus3', 'yMinus2', 'yMinus1', 'avg'],
  12: ['avg'],
  13: ['yMinus4', 'yMinus3', 'yMinus2', 'yMinus1', 'year'],
  14: ['year'],
  15: ['year'],
  16: ['yMinus3', 'yMinus2', 'yMinus1', 'avg'],
  17: ['yMinus3', 'yMinus2', 'yMinus1', 'avg'],
};
const B_PERCENT_ROWS = [12, 15, 16, 17];
const B_TEXT_OPTIONS: Record<number, string[]> = { 12: ['מעל 75'], 15: ['מעל 200'] };

const PART_B: CellFields[] = Object.entries(B_FORM_COLUMNS).flatMap(([row, columns]) =>
  columns.map(column =>
    blank(
      `B.r${row}.${column}`,
      `${B_ROW_LABELS[Number(row)]}: ${column}`,
      B_PERCENT_ROWS.includes(Number(row)) ? 'PERCENT' : 'NUMBER',
      { options: B_TEXT_OPTIONS[Number(row)] ?? null },
    ),
  ),
);

const C_BOXES = ['patent', 'software', 'plantBreedersRight', 'otherKnowhow'];
const C_BOX_LABELS: Record<string, string> = {
  patent: 'זכות לפי חוק הפטנטים',
  software: 'תוכנת מחשב',
  plantBreedersRight: 'זכות לפי חוק זכות מטפחים',
  otherKnowhow: 'ידע אחר',
};
const PART_C: CellFields[] = C_BOXES.flatMap(box => [
  blank(`C.f18.${box}`, C_BOX_LABELS[box], 'CHECKBOX'),
  blank(`C.f18.${box}.description`, `${C_BOX_LABELS[box]}: תיאור`, 'TEXT'),
]);

export const D_COLUMNS = [
  'israelQualifying',
  'israelNonQualifying',
  'abroadQualifying',
  'abroadNonQualifying',
  'totalQualifying',
  'totalNonQualifying',
];
export const D_CROSSED = [
  'D.r25.israelNonQualifying',
  'D.r25.abroadNonQualifying',
  'D.r25.totalNonQualifying',
  'D.r27.israel',
  'D.r27.abroad',
];
const PART_D: CellFields[] = [
  ...[20, 21, 22, 23, 24, 25, 26].flatMap(row =>
    (row === 25 ? ['israelQualifying', 'abroadQualifying', 'totalQualifying'] : D_COLUMNS).map(
      column => blank(`D.r${row}.${column}`, `row ${row} ${column}`, 'NUMBER'),
    ),
  ),
  blank('D.r27.total', 'יחס הוצאות מו״פ', 'PERCENT'),
];

export type ClassificationFixture = {
  id: string;
  counterpartyId: string | null;
  counterpartyName: string | null;
  taxCategoryId: string;
  taxCategoryName: string | null;
  sortCode: number;
  amount: number;
  row: number;
  location: string;
  qualifying: boolean;
  source: string;
  overrideYear: number | null;
  chargeIds: string[];
};

export type EligibilityFixture = {
  status: string;
  eligibleBy: string[];
  tests: { test: string; status: string; detail: string }[];
};

export type TechOptions = {
  /** The status of Part B (the other two are available) */
  partBStatus?: 'AVAILABLE' | 'NOT_YET_COMPUTED';
  classification?: ClassificationFixture[];
  eligibility?: EligibilityFixture;
  assets?: {
    id: string;
    kind: string;
    description: string;
    fromYear: number | null;
    toYear: number | null;
    productGroup: string | null;
  }[];
  nexusRatio?: number | null;
};

export const ELIGIBLE_BY_RD_AND_VC: EligibilityFixture = {
  status: 'ELIGIBLE',
  eligibleBy: ['RD_RATIO', 'VENTURE_CAPITAL'],
  tests: [
    { test: 'RD_RATIO', status: 'HOLDS', detail: 'Average R&D is 9.0% of average revenue.' },
    { test: 'RD_EMPLOYEES', status: 'FAILS', detail: 'R&D employees are 10.0% of the headcount.' },
    { test: 'VENTURE_CAPITAL', status: 'HOLDS', detail: 'Field 4 shows an investment in 2020.' },
    { test: 'REVENUE_GROWTH', status: 'UNKNOWN', detail: 'Revenue of 2020 is blank.' },
    { test: 'HEADCOUNT_GROWTH', status: 'FAILS', detail: 'Fewer than 50 employees in 2021.' },
    {
      test: 'INNOVATION_AUTHORITY_APPROVAL',
      status: 'FAILS',
      detail: 'Field 3 shows no approval.',
    },
  ],
};

export type RowStatus = 'AVAILABLE' | 'NOT_YET_COMPUTED' | 'NOT_APPLICABLE';

export type ReportOptions = {
  year?: number;
  version?: string | null;
  /** The status of Parts B to D */
  laterParts?: 'NOT_APPLICABLE' | 'NOT_YET_COMPUTED';
  /**
   * The status of each Part F row, the columns the company may use (the server's enum, `C7_5`) and
   * the columns the paper form leaves open (the form's matrix when left out)
   */
  rows?: Record<number, { status: RowStatus; allowed: string[]; form?: string[] }>;
  /** Values for cells, by cell ID, replacing the blank cell */
  cells?: Record<string, Partial<CellFields>>;
  baselineSourceYear?: number | null;
  /**
   * A technological enterprise: Parts B to D are computed (their cells carry the values given in
   * `cells`) and the report has the owner, the eligibility verdict and the classification table
   */
  tech?: TechOptions;
};

/** A preferred enterprise in development area A: rows 36 and 38 apply, 35 and 37 do not */
export const PFE_AREA_A_ROWS: NonNullable<ReportOptions['rows']> = {
  35: { status: 'NOT_APPLICABLE', allowed: [] },
  36: { status: 'AVAILABLE', allowed: ['C7_5', 'CORP'] },
  37: { status: 'NOT_APPLICABLE', allowed: [] },
  38: { status: 'AVAILABLE', allowed: ['CORP'] },
};

/** A preferred enterprise spread over both areas: the form's own 7.5% and 16% columns */
export const DISTRIBUTED_ROWS: NonNullable<ReportOptions['rows']> = {
  ...PFE_AREA_A_ROWS,
  36: { status: 'AVAILABLE', allowed: ['C7_5', 'C16', 'CORP'] },
};

/** A technological enterprise: every row of Part F applies and is computed */
export const PTE_ROWS: NonNullable<ReportOptions['rows']> = {
  // a technological enterprise that is not a special one: row 35 only at 7.5% and 12%
  35: { status: 'AVAILABLE', allowed: ['C7_5', 'C12'] },
  36: { status: 'AVAILABLE', allowed: ['C7_5', 'C16', 'CORP'] },
  37: { status: 'AVAILABLE', allowed: ['CORP'] },
  38: { status: 'AVAILABLE', allowed: ['CORP'] },
};

/** The report as the sheet fragment reads it (the cells carry their own values) */
export function sheetData(options: ReportOptions = {}): SheetData {
  const year = options.year ?? 2024;
  const rows = options.rows ?? PFE_AREA_A_ROWS;
  const withValues = (list: CellFields[]) =>
    list.map(cell => ({ id: `cell:${cell.cellId}`, ...cell, ...options.cells?.[cell.cellId] }));
  // a cell outside the matrix that holds a value is kept by the server
  const known = new Set(PART_F.map(cell => cell.cellId));
  const extraF = Object.keys(options.cells ?? {})
    .filter(cellId => cellId.startsWith('F.r') && !known.has(cellId))
    .map(cellId => blank(cellId, cellId, 'NUMBER'));
  const later = options.laterParts ?? 'NOT_APPLICABLE';
  const tech = options.tech;

  return {
    id: `report:${year}`,
    year,
    version: options.version === undefined ? '2021-10' : options.version,
    applicableParts: ['A', 'B', 'C', 'D', 'E', 'F', 'DECLARATION'].map(part => ({
      id: `part:${part}`,
      part,
      status: tech
        ? part === 'B'
          ? (tech.partBStatus ?? 'AVAILABLE')
          : 'AVAILABLE'
        : ['B', 'C', 'D'].includes(part)
          ? later
          : 'AVAILABLE',
    })),
    partFRows: F_ROWS.map(row => ({
      id: `row:${row}`,
      row,
      status: rows[row].status,
      allowedColumns: rows[row].allowed,
      formColumns: rows[row].form ?? FORM_MATRIX[row],
    })),
    partA: withValues(PART_A),
    partE: {
      id: 'part-e',
      effectiveBaselineSourceYear: options.baselineSourceYear ?? null,
      rows: E_ROWS.map(row => ({ id: `e-row:${row}`, row, label: E_ROW_LABELS[row] })),
      cells: withValues(PART_E),
    },
    partF: {
      id: 'part-f',
      totals: F_COLUMNS.map(column => ({
        id: `total:${column}`,
        column: column.toUpperCase(),
        label: F_COLUMN_LABELS[column],
      })),
      cells: withValues([...PART_F, ...extraF]),
    },
    declaration: withValues(DECLARATION),
    ...(tech ? techFields(tech, withValues) : {}),
  } as unknown as SheetData;
}

function techFields(
  tech: TechOptions,
  withValues: (list: CellFields[]) => (CellFields & { id: string })[],
) {
  return {
    owner: { id: 'owner-1' },
    partB: {
      id: 'part-b',
      columns: B_COLUMNS.map((column, index) => ({
        id: `b-col:${column}`,
        column: B_COLUMN_ENUMS[index],
        label:
          column === 'avg' ? 'ממוצע' : column === 'year' ? 'שנת המס' : `שנת המס פחות ${4 - index}`,
        year: column === 'avg' ? null : 2020 + index,
      })),
      rows: Object.keys(B_FORM_COLUMNS).map(row => ({
        id: `b-row:${row}`,
        row: Number(row),
        label: B_ROW_LABELS[Number(row)],
        formColumns: B_FORM_COLUMNS[Number(row)].map(
          column => B_COLUMN_ENUMS[B_COLUMNS.indexOf(column)],
        ),
        cellIds: B_FORM_COLUMNS[Number(row)].map(column => `B.r${row}.${column}`),
      })),
      cells: withValues(PART_B),
      eligibility: {
        id: 'eligibility',
        ...(tech.eligibility ?? ELIGIBLE_BY_RD_AND_VC),
        tests: (tech.eligibility ?? ELIGIBLE_BY_RD_AND_VC).tests.map(test => ({
          id: `test:${test.test}`,
          ...test,
        })),
      },
    },
    partC: {
      id: 'part-c',
      cells: withValues(PART_C),
      activeAssets: tech.assets ?? [],
    },
    partD: {
      id: 'part-d',
      crossedCellIds: D_CROSSED,
      nexusRatio: tech.nexusRatio === undefined ? 0.8 : tech.nexusRatio,
      qualifyingRd: null,
      totalRd: null,
      startDate: '2019-03-01',
      cells: withValues(PART_D),
      classification: tech.classification ?? [],
    },
  };
}

/** A filled-in preferred enterprise in area A: the cells the domain computes for it */
export function pfeAreaACells(): NonNullable<ReportOptions['cells']> {
  return {
    'A.taxYear': { numberValue: 2024 },
    'A.companyName': { textValue: 'חברת בדיקה בע״מ' },
    'A.fileNumber': { textValue: '514000000' },
    'A.address': { textValue: 'הרצל 1, תל אביב' },
    'A.assessingOffice': { textValue: 'תל אביב 3' },
    'A.incorporationDate': { textValue: '01/02/2015' },
    'A.f2.areaA': { textValue: '☑' },
    'A.f2.other': { textValue: '☐' },
    'A.f5.direct': { textValue: '☑', computedTextValue: '☑' },
    'A.f5.indirect': { textValue: '☐' },
    'A.f7.status': { textValue: NO },
    'E.r31.baseline': { numberValue: 8, source: 'INPUT' },
    'E.r31.year': { numberValue: 12.5 },
    'E.r31.changeAmount': { numberValue: 4.5 },
    'E.r31.changeRate': { numberValue: 56.25 },
    'E.r33.baseline': { numberValue: 1_000_000 },
    'E.r33.year': { numberValue: 1_500_000 },
    'E.r33.changeAmount': { numberValue: 500_000 },
    'E.r33.changeRate': { numberValue: 50 },
    'F.r36.c7_5': { numberValue: 2_000_000, computedNumberValue: 2_000_000 },
    'F.r38.corp': { numberValue: 500_000, computedNumberValue: 500_000 },
    'F.total.c7_5': { numberValue: 2_000_000 },
    'F.total.corp': { numberValue: 500_000 },
    'DECLARATION.date': { textValue: '30/06/2025', source: 'INPUT' },
    'DECLARATION.name': { textValue: 'דנה לוי', source: 'INPUT' },
    'DECLARATION.role': { textValue: 'מנהלת כספים', source: 'INPUT' },
  };
}
