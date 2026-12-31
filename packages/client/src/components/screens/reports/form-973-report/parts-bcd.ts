import { formatStringifyAmount } from '../../../../helpers/index.js';
import { t } from '../../../../i18n/index.js';
import { formatFormAmount } from '../tax-form-print-kit/index.js';

/**
 * Parts B, C and D of form 973 (a technological enterprise): the form's layout that the server
 * does not send (the Part D grid, the Part C boxes, the Hebrew texts of the eligibility verdict)
 * and the views of what it does send. Where the server describes the layout (Part B's open
 * columns and cell IDs, Part D's crossed cells), the sheet follows it rather than a copy here.
 */

// ---------------------------------------------------------------------------------------------
// Part B: the eligibility grid
// ---------------------------------------------------------------------------------------------

export type PartBColumn = 'yMinus4' | 'yMinus3' | 'yMinus2' | 'yMinus1' | 'year' | 'avg';

/** The server's column enum (`Y_MINUS_4`) as the token of a cell ID (`yMinus4`) */
export function partBColumnToken(column: string): PartBColumn {
  const words = column.toLowerCase().split('_');
  return [
    words[0],
    ...words.slice(1).map(word => word.charAt(0).toUpperCase() + word.slice(1)),
  ].join('') as PartBColumn;
}

/** The ID of a Part B cell: `B.r10.yMinus4` */
export function partBCellId(row: number, column: PartBColumn): string {
  return `B.r${row}.${column}`;
}

export type PartBColumnView = { column: PartBColumn; label: string; year: number | null };

export type PartBRowView = {
  row: number;
  label: string;
  /** The columns the paper form leaves open; the form crosses out every other cell of the row */
  formColumns: readonly PartBColumn[];
  /** The cell ID of each of `formColumns` */
  cellIds: readonly string[];
};

/**
 * The ID of the cell of a row in a column, or null when the paper form crosses that cell out (the
 * row has no cell there)
 */
export function partBOpenCellId(row: PartBRowView, column: PartBColumn): string | null {
  const index = row.formColumns.indexOf(column);
  return index === -1 ? null : (row.cellIds[index] ?? partBCellId(row.row, column));
}

/** Rows whose figure is a weighted headcount (13, 14): printed with one decimal */
const PART_B_HEADCOUNT_ROWS: ReadonlySet<number> = new Set([13, 14]);

/**
 * A Part B figure as the form prints it: a PERCENT cell with one decimal, the headcounts of rows
 * 13 and 14 with one decimal, whole shekels for the other figures (rows 10 and 11); the rates are
 * computed from the unrounded figures
 */
export function formatPartBValue(row: number, kind: string, value: number): string {
  if (kind === 'PERCENT') {
    return `${formatStringifyAmount(value, 1)}%`;
  }
  return PART_B_HEADCOUNT_ROWS.has(row) ? formatStringifyAmount(value, 1) : formatFormAmount(value);
}

// ---------------------------------------------------------------------------------------------
// The eligibility verdict
// ---------------------------------------------------------------------------------------------

export type EligibilityStatus = 'ELIGIBLE' | 'NOT_ELIGIBLE' | 'UNDETERMINED';
export type EligibilityTestStatus = 'HOLDS' | 'FAILS' | 'UNKNOWN';
export type EligibilityTestId =
  | 'RD_RATIO'
  | 'RD_EMPLOYEES'
  | 'VENTURE_CAPITAL'
  | 'REVENUE_GROWTH'
  | 'HEADCOUNT_GROWTH'
  | 'INNOVATION_AUTHORITY_APPROVAL';

export type EligibilityView = {
  status: EligibilityStatus;
  /** The tests that make the enterprise eligible; empty unless it is */
  eligibleBy: readonly EligibilityTestId[];
  tests: readonly { test: EligibilityTestId; status: EligibilityTestStatus; detail: string }[];
};

export const ELIGIBILITY_STATUS_LABELS: Readonly<Record<EligibilityStatus, string>> = {
  ELIGIBLE: 'זכאי',
  NOT_ELIGIBLE: 'לא זכאי',
  UNDETERMINED: 'לא ניתן לקבוע',
};

export const ELIGIBILITY_TEST_STATUS_LABELS: Readonly<Record<EligibilityTestStatus, string>> = {
  HOLDS: 'מתקיים',
  FAILS: 'לא מתקיים',
  UNKNOWN: 'לא ידוע',
};

/**
 * The tests of the definition of a technological enterprise (section 51כד), by name. The panel
 * shows the server's `detail` under each (the thresholds and the figures), so the thresholds are
 * not repeated here where they could drift from the server's rules.
 */
export const ELIGIBILITY_TEST_LABELS: Readonly<Record<EligibilityTestId, string>> = {
  RD_RATIO: 'שיעור הוצאות המו״פ (שורה 12)',
  RD_EMPLOYEES: 'שיעור עובדי המו״פ (שורה 15)',
  VENTURE_CAPITAL: 'השקעה של קרן הון סיכון (סעיף 4)',
  REVENUE_GROWTH: 'גידול בהכנסות (שורה 17)',
  HEADCOUNT_GROWTH: 'גידול בעובדים (שורה 16)',
  INNOVATION_AUTHORITY_APPROVAL: 'אישור הרשות לחדשנות (סעיף 3)',
};

/** The sentence under the verdict: what the status rests on */
export function eligibilityHeadline(eligibility: EligibilityView): string {
  switch (eligibility.status) {
    case 'ELIGIBLE': {
      const by = eligibility.eligibleBy.map(test => ELIGIBILITY_TEST_LABELS[test]);
      return by.length > 0 ? `זכאי לפי: ${by.join('; ')}` : 'זכאי';
    }
    case 'NOT_ELIGIBLE': {
      return 'אף מסלול לזכאות אינו יכול להתקיים עם הנתונים שבדוח';
    }
    default: {
      return 'חסר נתון שעשוי לשנות את התוצאה';
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Part C: the benefited intangible assets
// ---------------------------------------------------------------------------------------------

export type PartCBox = 'patent' | 'software' | 'plantBreedersRight' | 'otherKnowhow';
/** The boxes in the order the form prints them */
export const PART_C_BOXES: readonly PartCBox[] = [
  'patent',
  'software',
  'plantBreedersRight',
  'otherKnowhow',
];

export function partCBoxCellId(box: PartCBox): string {
  return `C.f18.${box}`;
}

export function partCDescriptionCellId(box: PartCBox): string {
  return `C.f18.${box}.description`;
}

export type ActiveAssetView = {
  id: string;
  kind: string;
  description: string;
  fromYear: number | null;
  toYear: number | null;
  productGroup: string | null;
};

export const ASSET_KIND_LABELS: Readonly<Record<string, string>> = {
  PATENT: 'Patent',
  SOFTWARE: 'Software',
  PLANT_BREEDERS_RIGHT: 'Plant breeders’ right',
  OTHER_KNOWHOW: 'Other know-how',
};

/** The years an asset is the enterprise's benefited asset: `2021 to 2024`, `2021 on` */
export function assetYearsText(asset: Pick<ActiveAssetView, 'fromYear' | 'toYear'>): string {
  if (asset.fromYear === null) {
    return asset.toYear === null ? 'all years' : `up to ${asset.toYear}`;
  }
  return asset.toYear === null ? `${asset.fromYear} on` : `${asset.fromYear} to ${asset.toYear}`;
}

// ---------------------------------------------------------------------------------------------
// Part D: R&D expenses and the nexus ratio
// ---------------------------------------------------------------------------------------------

export type PartDColumn =
  | 'israelQualifying'
  | 'israelNonQualifying'
  | 'abroadQualifying'
  | 'abroadNonQualifying'
  | 'totalQualifying'
  | 'totalNonQualifying';

/** The six columns in the order the form prints them: Israel, abroad, total, each by qualifying */
export const PART_D_COLUMNS: readonly PartDColumn[] = [
  'israelQualifying',
  'israelNonQualifying',
  'abroadQualifying',
  'abroadNonQualifying',
  'totalQualifying',
  'totalNonQualifying',
];

/** The column groups of the header, each over a qualifying and a non-qualifying column */
export const PART_D_COLUMN_GROUPS: readonly { key: string; label: string }[] = [
  { key: 'israel', label: 'בישראל' },
  { key: 'abroad', label: 'מחוץ לישראל' },
  { key: 'total', label: 'סה״כ' },
];
export const PART_D_QUALIFYING_LABEL = 'מוכרות';
export const PART_D_NON_QUALIFYING_LABEL = 'לא מוכרות';

export type PartDGridRow = 20 | 21 | 22 | 23 | 24 | 25 | 26;
/** Rows 20 to 26 of the six-column grid; row 27, the ratio, is one merged cell */
export const PART_D_GRID_ROWS: readonly PartDGridRow[] = [20, 21, 22, 23, 24, 25, 26];
export const PART_D_RATIO_ROW = 27;
export const PART_D_RATIO_CELL = 'D.r27.total';
/** The crossed cells of row 27 (the Israel and the abroad cells); the ratio spans the totals */
export const PART_D_RATIO_CROSSED = { israel: 'D.r27.israel', abroad: 'D.r27.abroad' } as const;

export const PART_D_ROW_LABELS: Readonly<Record<number, string>> = {
  20: 'הוצאו במישרין על-ידי המפעל',
  21: 'רכישת ידע',
  22: 'קבלני משנה קשורים',
  23: 'קבלני משנה לא קשורים',
  24: 'מעסיק משאיל',
  25: 'סה״כ הוצאות מו״פ מוכרות',
  26: 'סה״כ הוצאות מו״פ',
  27: 'יחס הוצאות מו״פ',
};

export function partDCellId(row: PartDGridRow, column: PartDColumn): string {
  return `D.r${row}.${column}`;
}

/**
 * The total columns of rows 20 to 26 are the sum of the Israel and abroad cells next to them: the
 * server computes them and refuses an override
 */
export function isPartDTotalCell(cellId: string): boolean {
  return /^D\.r2[0-6]\.total(Non)?Qualifying$/.test(cellId);
}

/**
 * Whether the paper form crosses this Part D cell out: the server lists the cells it has no layout
 * for (`crossedCellIds`), and a cell of the grid that the report does not have is crossed too
 */
export function isPartDCellCrossed(
  cellId: string,
  crossedCellIds: ReadonlySet<string>,
  cellIds: ReadonlySet<string>,
): boolean {
  return crossedCellIds.has(cellId) || !cellIds.has(cellId);
}

/** The place and the qualifying status as the classification table words them */
export const LOCATION_LABELS: Readonly<Record<string, string>> = {
  ISRAEL: t('Israel'),
  ABROAD: t('Abroad'),
};

/** What a ratio override may be: a percentage */
export const PART_D_RATIO_RANGE = { min: 0, max: 100 } as const;

/** The nexus ratio (a fraction) as a percent, for the screen */
export function formatNexusRatio(ratio: number | null): string {
  return ratio === null ? t('not computed') : `${formatStringifyAmount(ratio * 100, 1)}%`;
}

// ---------------------------------------------------------------------------------------------
// The classification table
// ---------------------------------------------------------------------------------------------

export type ClassificationSource = 'DEFAULT' | 'BUSINESS' | 'PROFILE' | 'OVERRIDE';

export type ClassificationRowView = {
  id: string;
  counterpartyId: string | null;
  counterpartyName: string | null;
  taxCategoryId: string;
  taxCategoryName: string | null;
  sortCode: number;
  amount: number;
  row: number;
  location: 'ISRAEL' | 'ABROAD';
  qualifying: boolean;
  source: ClassificationSource;
  /** The profile year of the override in force, when `source` is OVERRIDE */
  overrideYear: number | null;
  chargeIds: readonly string[];
};

export type PartDView = {
  crossedCellIds: ReadonlySet<string>;
  /** A fraction from 0 to 1 */
  nexusRatio: number | null;
  qualifyingRd: number | null;
  totalRd: number | null;
  startDate: string | null;
  classification: readonly ClassificationRowView[];
};

export const CLASSIFICATION_SOURCE_LABELS: Readonly<Record<ClassificationSource, string>> = {
  DEFAULT: t('Default'),
  BUSINESS: t('Vendor setting'),
  PROFILE: t('Tools used in Israel'),
  OVERRIDE: t('Override'),
};

/** The sort codes of R&D salaries: never a tool */
const RND_SALARY_SORT_CODES: readonly number[] = [930, 931];

/**
 * The tax categories the profile's list of R&D tools used in Israel can name: those of the
 * classification table, each once, without the salary categories, by name.
 */
export function rndToolsTaxCategoryOptions(
  rows: readonly Pick<ClassificationRowView, 'taxCategoryId' | 'taxCategoryName' | 'sortCode'>[],
): { id: string; name: string | null }[] {
  const options = new Map<string, { id: string; name: string | null }>();
  for (const row of rows) {
    if (!RND_SALARY_SORT_CODES.includes(row.sortCode) && !options.has(row.taxCategoryId)) {
      options.set(row.taxCategoryId, { id: row.taxCategoryId, name: row.taxCategoryName });
    }
  }
  return [...options.values()].toSorted((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
}

/** Where an override in force was saved: "this year" or "set in 2023" */
export function overrideOriginText(overrideYear: number | null, year: number): string {
  if (overrideYear === null) {
    return t('saved on an unknown year');
  }
  return overrideYear === year ? t('set this year') : t('set in {year}', { year: overrideYear });
}
