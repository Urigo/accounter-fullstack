import { readInlineData } from 'relay-runtime';
import type { Report973CellOverrideInput } from '../../../../gql/schema-types.js';
import {
  FALLBACK_MIN_YEAR,
  includeYears,
  listYearsLatestFirst,
} from '../../../../hooks/use-business-year-range.js';
import { t } from '../../../../i18n/index.js';
import type { Report973_cell$key } from '../../../../relay/__generated__/Report973_cell.graphql.js';
import type {
  Report973_partsBcd$data,
  Report973_partsBcd$key,
} from '../../../../relay/__generated__/Report973_partsBcd.graphql.js';
import type { Report973_report$key } from '../../../../relay/__generated__/Report973_report.graphql.js';
import { parseOptionalNumber } from '../form-1214-report/editors/form-values.js';
import { formatFormAmount, formatFormPercent } from '../tax-form-print-kit/index.js';
import {
  isPartDTotalCell,
  PART_D_RATIO_CELL,
  PART_D_RATIO_RANGE,
  partBColumnToken,
  type ActiveAssetView,
  type ClassificationRowView,
  type EligibilityView,
  type PartBColumnView,
  type PartBRowView,
  type PartDView,
} from './parts-bcd.js';
import { cellFragment, partsBcdFragment, reportFragment } from './report-973.js';

/**
 * Everything the form 973 screen knows about the server's report lives here: the form's layout
 * (cell IDs, Hebrew labels, which Part F cells the form crosses out) and the mapping of the
 * GraphQL report onto a view the sheet reads by cell ID. The components never touch the generated
 * types, so a change of the server's schema stays local to this file and its fragments.
 */

/** The first tax year form 973 (and the server's report) covers */
export const MIN_FORM_973_YEAR = 2017;

/**
 * Latest first, from the current year back to the business's first year (`useBusinessYearRange`),
 * but never before the first year of the form. The selected year stays listed even outside that
 * range, so the select never renders blank.
 */
export function selectableForm973Years(
  today: Date = new Date(),
  {
    firstYear = FALLBACK_MIN_YEAR,
    selectedYear,
  }: { firstYear?: number; selectedYear?: number } = {},
): number[] {
  const current = today.getFullYear();
  const minYear = Math.min(Math.max(firstYear, MIN_FORM_973_YEAR), current);
  return listYearsLatestFirst(includeYears({ minYear, maxYear: current }, [selectedYear]));
}

/**
 * The tax year the page shows: the URL's `?year=` when it is a year the form covers, otherwise the
 * year the annual audit is closing, the previous one.
 */
export function resolveForm973Year(yearParam: string | null, today: Date = new Date()): number {
  const current = today.getFullYear();
  if (yearParam && /^\d{4}$/.test(yearParam)) {
    const year = Number.parseInt(yearParam, 10);
    if (year >= MIN_FORM_973_YEAR && year <= current) {
      return year;
    }
  }
  return Math.max(MIN_FORM_973_YEAR, current - 1);
}

/** The PDF's default name: the browser names a printed page after its title */
export function form973FileName(year: number): string {
  return `form-973-${year}`;
}

// ---------------------------------------------------------------------------------------------
// The layout: IDs and labels, as the server's layout (form 973 updated to 10.2021) defines them
// ---------------------------------------------------------------------------------------------

// The printed texts of the form, verbatim from the Tax Authority's paper form (10.2021)
export const FORM_973_NUMBER = '973';
export const FORM_973_TITLE = 'הודעה שנתית למפעל טכנולוגי / מועדף';
/** The marker after the title and the footnote it points to */
export const FORM_973_TITLE_MARKER = '(1)';
export const FORM_973_FOOTNOTE =
  '(1) מפעל מועדף שעל הכנסתו המועדפת חלה הגדרת ״הכנסה מועדפת״ כנוסחה לאחר תיקון מס׳ 73 לחוק.';
export const FORM_973_TAX_YEAR_LEAD = 'לשנת המס';
export const FORM_973_TAX_YEAR_TAIL = '(להלן ״שנת המס״)';
export const FORM_973_TERMS_NOTE =
  'לכל מונח בטופס זה תהא המשמעות הנודעת לו בחוק לעידוד השקעות הון, התשי״ט - 1959 (להלן: ״החוק״) ובתקנות לעידוד השקעות הון (הכנסה טכנולוגית מועדפת ורווח הון למפעל טכנולוגי) התשע״ז - 2017 (להלן: ״התקנות״)';
export const FORM_973_PART_TITLES = {
  A: 'חלק א',
  B: 'חלק ב',
  C: 'חלק ג',
  D: 'חלק ד',
  E: 'חלק ה',
  F: 'חלק ו',
} as const;
/** Parts of a technological enterprise the report does not compute: printed empty, filled by hand */
export const FORM_973_MANUAL_PART_TITLES = {
  B: FORM_973_PART_TITLES.B,
  C: FORM_973_PART_TITLES.C,
  D: FORM_973_PART_TITLES.D,
} as const;
export const MANUAL_BOX_LABEL = 'ימולא ידנית';
export const DECLARATION_TITLE = 'הצהרה';
export const DECLARATION_TEXT =
  'אני הח״מ, מצהיר/ה בזה כי כל הנתונים בדוח זה על נספחיו, הם נכונים ומלאים וכי החברה עומדת בהגדרת ״חברה מועדפת״ שבסעיף 51 לחוק ובכל התנאים הקבועים בו ובדרישות התיעוד והמעקב הקבועות בתקנה 8 ו/או 5 לתקנות. ידוע לי כי מסירת נתונים שאינם נכונים מהווה עבירה על פי חוק.';
/** The parts among B, C and D the report does not compute, in order: they print as empty boxes */
export function manualPartsOf(view: Pick<Form973View, 'partStatus'>): ('B' | 'C' | 'D')[] {
  return (['B', 'C', 'D'] as const).filter(part => view.partStatus(part) === 'NOT_YET_COMPUTED');
}

/** What the page asks before printing while these parts are left to fill in by hand */
export function manualPartsPrintNotice(parts: readonly string[]): string {
  return t(
    'Parts {parts} of the form are not computed: they print as empty boxes to fill in by hand.',
    {
      parts: parts.join(', '),
    },
  );
}

export const PART_A_CELLS = {
  companyName: 'A.companyName',
  fileNumber: 'A.fileNumber',
  address: 'A.address',
  assessingOffice: 'A.assessingOffice',
  incorporationDate: 'A.incorporationDate',
  areaA: 'A.f2.areaA',
  otherArea: 'A.f2.other',
  approvalStatus: 'A.f3.status',
  approvalAuthority: 'A.f3.authority',
  vcStatus: 'A.f4.status',
  vcYear: 'A.f4.year',
  competitiveDirect: 'A.f5.direct',
  competitiveIndirect: 'A.f5.indirect',
  spteStatus: 'A.f6.status',
  groupRevenue: 'A.f6.groupRevenue',
  regulation10: 'A.f7.status',
} as const;

export const DECLARATION_CELLS = {
  date: 'DECLARATION.date',
  name: 'DECLARATION.name',
  role: 'DECLARATION.role',
  signature: 'DECLARATION.signature',
  stamp: 'DECLARATION.stamp',
} as const;

export type PartERow = 31 | 32 | 33 | 34;
export const PART_E_ROWS: readonly PartERow[] = [31, 32, 33, 34];
export const PART_E_ROW_LABELS: Readonly<Record<PartERow, string>> = {
  31: 'מספר עובדים בישראל',
  32: 'מספר עובדים בקבוצה',
  33: 'שכר עובדים בישראל',
  34: 'שכר עובדים בקבוצה',
};

export type PartEColumn = 'baseline' | 'year' | 'changeAmount' | 'changeRate';
export const PART_E_COLUMNS: readonly { column: PartEColumn; label: string }[] = [
  { column: 'baseline', label: 'ממוצע שנתיים' },
  { column: 'year', label: 'שנת המס' },
  { column: 'changeAmount', label: 'סכום השינוי' },
  { column: 'changeRate', label: 'שיעור השינוי' },
];

export function partECellId(row: PartERow, column: PartEColumn): string {
  return `E.r${row}.${column}`;
}

export type PartFRow = 35 | 36 | 37 | 38;
export const PART_F_ROWS: readonly PartFRow[] = [35, 36, 37, 38];
export const PART_F_ROW_LABELS: Readonly<Record<PartFRow, string>> = {
  35: 'הכנסה טכנולוגית מועדפת חייבת',
  36: 'הכנסה חייבת מועדפת לרבות המיוחסת לייצור',
  37: 'הכנסה חייבת מנכס שיווקי',
  38: 'הכנסה חייבת אחרת',
};
export const PART_F_TOTAL_LABEL = 'סה״כ';

export type PartFColumn = 'c5' | 'c6' | 'c7_5' | 'c8' | 'c12' | 'c16' | 'corp';
/** The rate columns in the order the form prints them */
export const PART_F_COLUMNS: readonly { column: PartFColumn; label: string }[] = [
  { column: 'c5', label: '5%' },
  { column: 'c6', label: '6%' },
  { column: 'c7_5', label: '7.5%' },
  { column: 'c8', label: '8%' },
  { column: 'c12', label: '12%' },
  { column: 'c16', label: '16%' },
  { column: 'corp', label: 'מס חברות' },
];

export function partFCellId(row: PartFRow, column: PartFColumn): string {
  return `F.r${row}.${column}`;
}

export function partFTotalCellId(column: PartFColumn): string {
  return `F.total.${column}`;
}

// ---------------------------------------------------------------------------------------------
// The view of a report
// ---------------------------------------------------------------------------------------------

export type CellKind = 'TEXT' | 'DATE' | 'NUMBER' | 'PERCENT' | 'CHOICE' | 'CHECKBOX' | 'MANUAL';
export type CellSource = 'COMPUTED' | 'OVERRIDE' | 'INPUT';

/** A finding of the report about one cell (its `path` is the cell's ID) */
export type CellIssue = {
  id: string;
  ruleId: string;
  severity: string;
  message: string;
  path?: string | null;
};
export type PartStatus = 'AVAILABLE' | 'NOT_YET_COMPUTED' | 'NOT_APPLICABLE';

/** One cell of the form, as the sheet reads it */
export type CellView = {
  cellId: string;
  label: string;
  kind: CellKind;
  options: readonly string[];
  unit: string | null;
  numberValue: number | null;
  /** The text of a text cell, a date as dd/mm/yyyy, a choice by its label, a box as ☑ or ☐ */
  textValue: string | null;
  source: CellSource;
  computedNumberValue: number | null;
  computedTextValue: string | null;
  /** The report's findings about this cell, errors first as the report orders them */
  issues: readonly CellIssue[];
};

export type Form973View = {
  year: number;
  /** The layout version; null when the year has none (the form is then blank) */
  version: string | null;
  /** The cell with this layout ID; a blank computed cell for an ID the report does not have */
  cell: (cellId: string) => CellView;
  /** The layout IDs of the cells the report has (a profile override of any other ID is stale) */
  cellIds: ReadonlySet<string>;
  /** Whether the form computes the part for the company's regimes */
  partStatus: (part: string) => PartStatus;
  /** The same for a row of Part F */
  partFRowStatus: (row: PartFRow) => PartStatus;
  /**
   * The columns of a Part F row the company may use, given its regimes and place of activity;
   * null when the report does not say
   */
  partFAllowedColumns: (row: PartFRow) => readonly PartFColumn[] | null;
  /**
   * The columns the paper form leaves open in a Part F row (it crosses out the others); null when
   * the report does not say
   */
  partFFormColumns: (row: PartFRow) => readonly PartFColumn[] | null;
  /** The row's label as the server prints it; the layout's own when the report has none */
  partERowLabel: (row: PartERow) => string;
  /** The column's heading as the server prints it; the layout's own when the report has none */
  partFColumnLabel: (column: PartFColumn) => string;
  /** The year of the profile Part E's baseline comes from; null when there is none */
  partEBaselineSourceYear: number | null;
  /** The company the report is for (to link to its business page); null when the report omits it */
  ownerId: string | null;
  /** Part B's grid and the eligibility verdict; null unless the company is a technological one */
  partB: PartBView | null;
  /** Part C's assets; null when the report has no Part C cells (the part does not apply) */
  partC: PartCView | null;
  /** Part D's figures and classification table; null when the report has no Part D cells */
  partD: PartDView | null;
};

export type PartBView = {
  columns: readonly PartBColumnView[];
  rows: readonly PartBRowView[];
  eligibility: EligibilityView;
};

export type PartCView = { assets: readonly ActiveAssetView[] };

/**
 * Whether the sheet crosses this Part F cell out: the paper form crosses out the cells outside its
 * matrix for the row (`formColumns`), whatever the company. Nothing is crossed when the report
 * does not list the row.
 */
export function isPartFCellCrossed(view: Form973View, row: PartFRow, column: PartFColumn): boolean {
  const open = view.partFFormColumns(row);
  return open !== null && !open.includes(column);
}

/**
 * Whether the paper form leaves this Part F cell open but the company's regimes and place of
 * activity cannot produce a value in it (the server's `allowedColumns` is narrower than the form's
 * matrix). The sheet prints it empty and uncrossed and tints it on screen only.
 */
export function isPartFCellRegimeExcluded(
  view: Form973View,
  row: PartFRow,
  column: PartFColumn,
): boolean {
  const allowed = view.partFAllowedColumns(row);
  return !isPartFCellCrossed(view, row, column) && allowed !== null && !allowed.includes(column);
}

/** The tooltip of a cell the company's regimes cannot fill */
export const REGIME_EXCLUDED_NOTE = t('Not expected for this company’s regime/area');

/**
 * A cell the report does not have, which only happens for a year without a layout (the report has
 * no cells then): an empty computed one, so the sheet still renders. The server sends every cell of
 * the form's matrix otherwise, blank ones with their label and kind.
 */
function missingCell(cellId: string, issues: readonly CellIssue[]): CellView {
  return {
    cellId,
    label: cellId,
    kind: 'TEXT',
    options: [],
    unit: null,
    numberValue: null,
    textValue: null,
    source: 'COMPUTED',
    computedNumberValue: null,
    computedTextValue: null,
    issues,
  };
}

/**
 * The report as the sheet reads it: every cell by its layout ID, and which parts and Part F rows
 * the form computes. Parts and rows the server does not list count as available.
 */
export function buildForm973View(
  data: Report973_report$key,
  issues: readonly CellIssue[] = [],
): Form973View {
  const report = readInlineData(reportFragment, data);
  const cells = new Map<string, CellView>();
  const issuesOf = (cellId: string): CellIssue[] => issues.filter(issue => issue.path === cellId);
  // Parts B to D are optional for the sheet (a preferred enterprise has none; a test may omit them)
  const bcd = readInlineData<Report973_partsBcd$key>(partsBcdFragment, report);
  const lists = [
    report.partA,
    bcd.partB?.cells ?? [],
    bcd.partC?.cells ?? [],
    bcd.partD?.cells ?? [],
    report.partE.cells,
    report.partF.cells,
    report.declaration,
  ];
  for (const list of lists) {
    for (const item of list) {
      const cell = readInlineData<Report973_cell$key>(cellFragment, item);
      cells.set(cell.cellId, {
        cellId: cell.cellId,
        label: cell.label,
        kind: cell.kind as CellKind,
        options: cell.options ?? [],
        unit: cell.unit ?? null,
        numberValue: cell.numberValue ?? null,
        textValue: cell.textValue ?? null,
        source: cell.source as CellSource,
        computedNumberValue: cell.computedNumberValue ?? null,
        computedTextValue: cell.computedTextValue ?? null,
        issues: issuesOf(cell.cellId),
      });
    }
  }
  const parts = new Map(report.applicableParts.map(item => [item.part as string, item.status]));
  const rows = new Map(report.partFRows.map(item => [item.row, item]));
  const rowLabels = new Map(report.partE.rows.map(item => [item.row, item.label]));
  const columnLabels = new Map(
    report.partF.totals.map(item => [item.column.toLowerCase(), item.label]),
  );
  // the server's column enum (C7_5) is the cell ID's token (c7_5) in capitals
  const columnsOf = (list: readonly string[] | undefined): PartFColumn[] | null =>
    list?.map(column => column.toLowerCase() as PartFColumn) ?? null;
  return {
    year: report.year,
    version: report.version ?? null,
    cell: cellId => cells.get(cellId) ?? missingCell(cellId, issuesOf(cellId)),
    cellIds: new Set(cells.keys()),
    partStatus: part => (parts.get(part) ?? 'AVAILABLE') as PartStatus,
    partFRowStatus: row => (rows.get(row)?.status ?? 'AVAILABLE') as PartStatus,
    partFAllowedColumns: row => columnsOf(rows.get(row)?.allowedColumns),
    partFFormColumns: row => columnsOf(rows.get(row)?.formColumns),
    partERowLabel: row => rowLabels.get(row) ?? PART_E_ROW_LABELS[row],
    partFColumnLabel: column =>
      columnLabels.get(column) ?? PART_F_COLUMNS.find(item => item.column === column)!.label,
    partEBaselineSourceYear: report.partE.effectiveBaselineSourceYear ?? null,
    ownerId: bcd.owner?.id ?? null,
    partB: buildPartBView(bcd.partB),
    partC: bcd.partC && bcd.partC.cells.length > 0 ? buildPartCView(bcd.partC) : null,
    partD: bcd.partD && bcd.partD.cells.length > 0 ? buildPartDView(bcd.partD) : null,
  };
}

function buildPartBView(partB: Report973_partsBcd$data['partB']): PartBView | null {
  if (!partB) {
    return null;
  }
  return {
    columns: partB.columns.map(item => ({
      column: partBColumnToken(item.column),
      label: item.label,
      year: item.year ?? null,
    })),
    rows: partB.rows.map(item => ({
      row: item.row,
      label: item.label,
      formColumns: item.formColumns.map(partBColumnToken),
      cellIds: item.cellIds,
    })),
    eligibility: {
      status: partB.eligibility.status,
      eligibleBy: partB.eligibility.eligibleBy,
      tests: partB.eligibility.tests.map(item => ({
        test: item.test,
        status: item.status,
        detail: item.detail,
      })),
    } as EligibilityView,
  };
}

function buildPartCView(partC: NonNullable<Report973_partsBcd$data['partC']>): PartCView {
  return {
    assets: partC.activeAssets.map(asset => ({
      id: asset.id,
      kind: asset.kind,
      description: asset.description,
      fromYear: asset.fromYear ?? null,
      toYear: asset.toYear ?? null,
      productGroup: asset.productGroup ?? null,
    })),
  };
}

function buildPartDView(partD: NonNullable<Report973_partsBcd$data['partD']>): PartDView {
  return {
    crossedCellIds: new Set(partD.crossedCellIds),
    nexusRatio: partD.nexusRatio ?? null,
    qualifyingRd: partD.qualifyingRd ?? null,
    totalRd: partD.totalRd ?? null,
    startDate: partD.startDate ?? null,
    classification: partD.classification.map((item): ClassificationRowView => ({
      id: item.id,
      counterpartyId: item.counterpartyId ?? null,
      counterpartyName: item.counterpartyName ?? null,
      taxCategoryId: item.taxCategoryId,
      taxCategoryName: item.taxCategoryName ?? null,
      sortCode: item.sortCode,
      amount: item.amount,
      row: item.row,
      location: item.location,
      qualifying: item.qualifying,
      source: item.source,
      overrideYear: item.overrideYear ?? null,
      chargeIds: item.chargeIds,
    })),
  };
}

// ---------------------------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------------------------

const countFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** A count or a number of billions: thousands separators, up to two decimals */
export function formatCount(value: number): string {
  return countFormat.format(value);
}

/**
 * A Part E figure as the form prints it: employees with up to two decimals (a weighted headcount),
 * salaries in whole shekels, the rate of change as a percent.
 */
export function formatPartEValue(row: PartERow, column: PartEColumn, value: number): string {
  if (column === 'changeRate') {
    return formatFormPercent(value);
  }
  return row === 31 || row === 32 ? formatCount(value) : formatFormAmount(value);
}

/** The ☑ / ☐ of a checkbox cell as a tick: null when the cell has no value (tick it by hand) */
export function isChecked(cell: CellView): boolean | null {
  if (cell.textValue === '☑') {
    return true;
  }
  return cell.textValue === '☐' ? false : null;
}

/** Whether a choice cell has this option selected; null when it has no value (tick it by hand) */
export function isChosen(cell: CellView, option: string): boolean | null {
  return cell.textValue === null ? null : cell.textValue === option;
}

/** A cell's value as text, for messages: what the form would print, or `none` */
export function displayValue(cell: {
  kind: CellKind;
  unit: string | null;
  numberValue: number | null;
  textValue: string | null;
}): string {
  if (cell.numberValue !== null) {
    if (cell.kind === 'PERCENT') {
      return formatFormPercent(cell.numberValue);
    }
    return cell.unit === 'NIS_BILLIONS'
      ? formatCount(cell.numberValue)
      : formatFormAmount(cell.numberValue);
  }
  return cell.textValue ?? t('none');
}

/** What the on-screen marker of a cell says: where the value came from. Null for a computed one */
export function sourceNote(cell: CellView): string | null {
  if (cell.source === 'OVERRIDE') {
    return t('Overridden; computed value {value}', {
      value: displayValue({
        ...cell,
        numberValue: cell.computedNumberValue,
        textValue: cell.computedTextValue,
      }),
    });
  }
  return cell.source === 'INPUT' ? t('From the form 973 profile') : null;
}

/**
 * A cell the page lets a person override. The title's year, the hand-signed cells, the Part F
 * totals and the Part D total columns (the sum of the cells next to them, always computed) and the
 * declaration (edited in the profile editor) are not.
 */
export function isCellEditable(cell: CellView): boolean {
  return (
    cell.kind !== 'MANUAL' &&
    cell.cellId !== 'A.taxYear' &&
    !cell.cellId.startsWith('F.total.') &&
    !isPartDTotalCell(cell.cellId) &&
    !cell.cellId.startsWith('DECLARATION.')
  );
}

/** Whether a cell holds a value (a number, a text or a ticked or unticked box) */
export function hasValue(cell: CellView): boolean {
  return cell.numberValue !== null || cell.textValue !== null;
}

// ---------------------------------------------------------------------------------------------
// Cell overrides
// ---------------------------------------------------------------------------------------------

/** An override as the profile query returns it: the member that is not used is null */
export type CellOverrideValue = {
  cellId: string;
  numberValue?: number | null;
  textValue?: string | null;
};

/** The overrides as the mutation takes them: only the member that is set */
export function toOverrideInput(
  overrides: readonly CellOverrideValue[],
): Report973CellOverrideInput[] {
  return overrides.map(override =>
    override.numberValue == null
      ? { cellId: override.cellId, textValue: override.textValue ?? '' }
      : { cellId: override.cellId, numberValue: override.numberValue },
  );
}

/** The list with this cell's override set (replacing its earlier one, or added at the end) */
export function withOverride(
  overrides: readonly CellOverrideValue[],
  next: CellOverrideValue,
): CellOverrideValue[] {
  const exists = overrides.some(override => override.cellId === next.cellId);
  return exists
    ? overrides.map(override => (override.cellId === next.cellId ? next : override))
    : [...overrides, next];
}

/** The list without this cell's override */
export function withoutOverride(
  overrides: readonly CellOverrideValue[],
  cellId: string,
): CellOverrideValue[] {
  return overrides.filter(override => override.cellId !== cellId);
}

/** `dd/mm/yyyy` as the ISO `yyyy-mm-dd` an override and a date input use; anything else is kept */
export function displayDateToIso(date: string): string {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date.trim());
  if (!match) {
    return date;
  }
  return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
}

/**
 * The text the override editor starts with: the saved override if the cell has one, otherwise the
 * value the form shows now. Dates are ISO and boxes `true` / `false`, as the server takes them.
 */
export function overrideDraftFor(cell: CellView, saved?: CellOverrideValue): string {
  if (saved) {
    return saved.numberValue == null ? (saved.textValue ?? '') : String(saved.numberValue);
  }
  switch (cell.kind) {
    case 'NUMBER':
    case 'PERCENT': {
      // a cell that prints a text option (Part B's "מעל 75") starts from that text
      if (cell.numberValue === null) {
        return cell.textValue ?? '';
      }
      return String(cell.numberValue);
    }
    case 'DATE': {
      return cell.textValue === null ? '' : displayDateToIso(cell.textValue);
    }
    case 'CHECKBOX': {
      return cell.textValue === '☑' ? 'true' : 'false';
    }
    default: {
      return cell.textValue ?? '';
    }
  }
}

export type OverrideParse =
  | { ok: true; value: { numberValue: number } | { textValue: string } }
  | { ok: false; error: string };

/** The range a number override may take, where the server limits it */
export type OverrideRange = { min: number; max: number };

/** The range the server accepts for a cell's override (the nexus ratio is a percentage), if any */
export function overrideRangeOf(cellId: string): OverrideRange | undefined {
  return cellId === PART_D_RATIO_CELL ? PART_D_RATIO_RANGE : undefined;
}

/**
 * What a person typed into the override editor, as the override to save, or why it cannot be. A
 * number or percent cell may print one of its `options` instead of a number (Part B rows 12 and
 * 15): that text is saved as a text override, as the server takes it. A `range` limits a number.
 */
export function parseOverrideDraft(
  kind: CellKind,
  text: string,
  { options = [], range }: { options?: readonly string[]; range?: OverrideRange } = {},
): OverrideParse {
  const trimmed = text.trim();
  switch (kind) {
    case 'NUMBER':
    case 'PERCENT': {
      if (options.includes(trimmed)) {
        return { ok: true, value: { textValue: trimmed } };
      }
      const parsedNumber = parseOptionalNumber(trimmed);
      if (parsedNumber === null) {
        return {
          ok: false,
          error:
            options.length > 0
              ? t('Enter a number or pick the text, or clear the override')
              : t('Enter a number, or clear the override'),
        };
      }
      if (parsedNumber === undefined) {
        return { ok: false, error: t('Enter a plain number, like 1234.5') };
      }
      if (range && (parsedNumber < range.min || parsedNumber > range.max)) {
        return {
          ok: false,
          error: t('Enter a number from {min} to {max}', { min: range.min, max: range.max }),
        };
      }
      return { ok: true, value: { numberValue: parsedNumber } };
    }
    case 'DATE': {
      return /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
        ? { ok: true, value: { textValue: trimmed } }
        : { ok: false, error: t('Pick a date') };
    }
    case 'CHECKBOX': {
      return trimmed === 'true' || trimmed === 'false'
        ? { ok: true, value: { textValue: trimmed } }
        : { ok: false, error: t('Tick or untick the box') };
    }
    case 'MANUAL': {
      return { ok: false, error: t('This cell is filled by hand on the printed form') };
    }
    default: {
      return trimmed === ''
        ? { ok: false, error: t('Enter a value, or clear the override') }
        : { ok: true, value: { textValue: trimmed } };
    }
  }
}
