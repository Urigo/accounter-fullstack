/**
 * Form 973 domain types.
 *
 * Everything under `report-973/domain/` is pure TypeScript: no providers, no `graphql-modules`, no
 * database. The server module maps its own data (regimes, books, profile) onto these shapes and
 * maps the result back to GraphQL. An ESLint `no-restricted-imports` override and
 * `__tests__/purity.test.ts` keep it that way.
 */

/** The parts of the form (plus the declaration block) a cell or an issue can belong to. */
export type Form973Part = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'DECLARATION';

export const FORM_973_PARTS: readonly Form973Part[] = ['A', 'B', 'C', 'D', 'E', 'F', 'DECLARATION'];

/** Issue severity, the same three levels as the 901א report (`Report901aIssue`). */
export type Form973Severity = 'ERROR' | 'WARNING' | 'INFO';

// ---------------------------------------------------------------------------------------------
// Regime family
// ---------------------------------------------------------------------------------------------

/**
 * The four regimes form 973 is about, named as the tax-incentive regime enum names them (the
 * legacy approved and benefited regimes are not part of form 973):
 *
 * - `PREFERRED_ENTERPRISE` (PFE, מפעל מועדף);
 * - `SPECIAL_PREFERRED_ENTERPRISE` (SPFE, מפעל מועדף מיוחד);
 * - `PREFERRED_TECHNOLOGY_ENTERPRISE` (PTE, מפעל טכנולוגי מועדף);
 * - `SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE` (SPTE, מפעל טכנולוגי מועדף מיוחד).
 */
export type Form973RegimeType =
  | 'PREFERRED_ENTERPRISE'
  | 'SPECIAL_PREFERRED_ENTERPRISE'
  | 'PREFERRED_TECHNOLOGY_ENTERPRISE'
  | 'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE';

/** The short names used in docs and rule messages. */
export type Form973RegimeCode = 'PFE' | 'SPFE' | 'PTE' | 'SPTE';

/**
 * A regime seen as two flags: "technology" (PTE / SPTE: all six parts of the form) against
 * "preferred" (PFE / SPFE: Parts A, E, F rows 36 and 38 and the declaration), and "special"
 * (SPFE / SPTE). A company can hold a preferred and a technological regime in the same year, so
 * the callers pass a list of families.
 */
export interface Form973RegimeFamily {
  type: Form973RegimeType;
  code: Form973RegimeCode;
  /** PTE or SPTE: a technological enterprise. */
  technology: boolean;
  /** SPFE or SPTE. */
  special: boolean;
}

/**
 * Where the enterprise operates (form field 2, "מקום פעילות"). `DISTRIBUTED` is a מפעל מבוזר: it
 * ticks both boxes and splits its income between the Area A and the other-area rates. The domain
 * type is independent of the database enum.
 */
export type Form973DevelopmentArea = 'AREA_A' | 'OTHER' | 'DISTRIBUTED';

/**
 * Development area with the share of the income earned in Area A. `areaAShare` is a **percent**
 * from 0 to 100 (35 = 35%), the unit of the database and GraphQL, and only meaningful for
 * `DISTRIBUTED`. 0 and 100 are legal but degenerate (not really distributed).
 */
export interface Form973AreaInput {
  /**
   * `null` = not stated. The default Part F split then assumes outside Area A, like
   * `statutoryTaxRateOf` does, while the area-dependent rate columns cannot be checked.
   */
  area: Form973DevelopmentArea | null;
  areaAShare?: number | null;
}

// ---------------------------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------------------------

/** A printed value: a number, or text (a Hebrew choice such as "לא", a date, a free text). */
export type Form973CellValue = number | string;

/**
 * Where a cell value came from:
 *
 * - `COMPUTED`: derived by the domain, or supplied by the caller from system data (books, settings);
 * - `INPUT`: an answer a person gave in the per-year 973 profile;
 * - `OVERRIDE`: a person replaced the computed value (the computed one stays in `computedValue`).
 */
export type Form973CellSource = 'COMPUTED' | 'OVERRIDE' | 'INPUT';

/** One cell of the form. */
export interface Form973Cell {
  /** Stable layout ID (see `form-layout.ts`), e.g. `E.r31.changeRate`. */
  id: string;
  /** What the form shows. `null` = blank (nothing is known, or the value is undefined). */
  value: Form973CellValue | null;
  source: Form973CellSource;
  /** What the domain computed without the override. `null` when there is nothing to compute. */
  computedValue: Form973CellValue | null;
}

/** Overrides keyed by cell ID. */
export type Form973CellOverrides = Readonly<Record<string, Form973CellValue>>;

// ---------------------------------------------------------------------------------------------
// Part B vocabulary
// ---------------------------------------------------------------------------------------------

/**
 * The rows of Part B (eligibility of a technological enterprise): (10) revenue, (11) R&D expenses,
 * (12) the R&D rate, (13) employees, (14) R&D employees, (15) the R&D employee rate, (16) the
 * headcount growth rate and (17) the revenue growth rate.
 */
export type PartBRow = 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17;

export const PART_B_ROWS: readonly PartBRow[] = [10, 11, 12, 13, 14, 15, 16, 17];

/** The five year columns of Part B: the four tax years before the tax year, and the tax year. */
export type PartBYearColumn = 'yMinus4' | 'yMinus3' | 'yMinus2' | 'yMinus1' | 'year';

export const PART_B_YEAR_COLUMNS: readonly PartBYearColumn[] = [
  'yMinus4',
  'yMinus3',
  'yMinus2',
  'yMinus1',
  'year',
];

/** The columns of Part B: the year columns and the average (of the three years before the tax year). */
export type PartBColumn = PartBYearColumn | 'avg';

export const PART_B_COLUMNS: readonly PartBColumn[] = [...PART_B_YEAR_COLUMNS, 'avg'];

/** A Part B cell ID: `B.r12.avg`. */
export type PartBCellId = `B.r${PartBRow}.${PartBColumn}`;

// ---------------------------------------------------------------------------------------------
// Part E vocabulary
// ---------------------------------------------------------------------------------------------

/**
 * The rows of Part E (activity scope): (31) employees in Israel, (32) employees in the group,
 * (33) employer-cost salaries in Israel, (34) employer-cost salaries in the group.
 */
export type PartERow = 31 | 32 | 33 | 34;

export const PART_E_ROWS: readonly PartERow[] = [31, 32, 33, 34];

/**
 * The columns of Part E: (28) the two-year average, the tax year, (29) the change amount and (30)
 * the change rate.
 */
export type PartEColumn = 'baseline' | 'year' | 'changeAmount' | 'changeRate';

export const PART_E_COLUMNS: readonly PartEColumn[] = [
  'baseline',
  'year',
  'changeAmount',
  'changeRate',
];

/** A Part E cell ID: `E.r31.baseline`. */
export type PartECellId = `E.r${PartERow}.${PartEColumn}`;

// ---------------------------------------------------------------------------------------------
// Part F vocabulary
// ---------------------------------------------------------------------------------------------

/** The rows of Part F. Rows 36 and 38 are the stage 1 rows. */
export type PartFRow = 35 | 36 | 37 | 38;

export const PART_F_ROWS: readonly PartFRow[] = [35, 36, 37, 38];

/**
 * The tax-rate columns of Part F, in the order the form prints them: 5%, 6%, 7.5%, 8%, 12%, 16%
 * and מס חברות (the regular corporate rate).
 */
export type PartFColumn = 'c5' | 'c6' | 'c7_5' | 'c8' | 'c12' | 'c16' | 'corp';

export const PART_F_COLUMNS: readonly PartFColumn[] = [
  'c5',
  'c6',
  'c7_5',
  'c8',
  'c12',
  'c16',
  'corp',
];

/** Whole-shekel amounts by row and column. A missing entry is an empty cell. */
export type PartFAmounts = Partial<Record<PartFRow, Partial<Record<PartFColumn, number>>>>;

/** A Part F cell ID: `F.r36.c7_5`. */
export type PartFCellId = `F.r${PartFRow}.${PartFColumn}`;

// ---------------------------------------------------------------------------------------------
// Part C vocabulary
// ---------------------------------------------------------------------------------------------

/**
 * The four boxes of Part C (field 18), by the kind of benefited intangible asset that ticks them:
 * a right under the Patents Law, computer software, a right under the Plant Breeders' Rights Law,
 * and other know-how. The names are the database enum's.
 */
export type BenefitedAssetKind = 'PATENT' | 'SOFTWARE' | 'PLANT_BREEDERS_RIGHT' | 'OTHER_KNOWHOW';

/** The Part C boxes in the order the form prints them. */
export const PART_C_KINDS: readonly BenefitedAssetKind[] = [
  'PATENT',
  'SOFTWARE',
  'PLANT_BREEDERS_RIGHT',
  'OTHER_KNOWHOW',
];

// ---------------------------------------------------------------------------------------------
// Part D vocabulary
// ---------------------------------------------------------------------------------------------

/**
 * The rows of Part D (R&D expenses and the nexus ratio): (20) direct, (21) knowledge acquisition,
 * (22) related subcontractors, (23) unrelated subcontractors, (24) loaned employer, (25) total
 * qualifying, (26) total, (27) the ratio.
 */
export type PartDRow = 20 | 21 | 22 | 23 | 24 | 25 | 26 | 27;

/** The rows of the six-column grid: 20 to 24 (the classified lines) and the total rows 25 and 26. */
export type PartDGridRow = 20 | 21 | 22 | 23 | 24 | 25 | 26;

/** The rows an R&D line can be classified under, 20 to 24. */
export type PartDDetailRow = 20 | 21 | 22 | 23 | 24;

export const PART_D_DETAIL_ROWS: readonly PartDDetailRow[] = [20, 21, 22, 23, 24];

/** The six columns of the grid (rows 20 to 26): Israel, abroad and total, each qualifying and not. */
export type PartDColumn =
  | 'israelQualifying'
  | 'israelNonQualifying'
  | 'abroadQualifying'
  | 'abroadNonQualifying'
  | 'totalQualifying'
  | 'totalNonQualifying';

export const PART_D_COLUMNS: readonly PartDColumn[] = [
  'israelQualifying',
  'israelNonQualifying',
  'abroadQualifying',
  'abroadNonQualifying',
  'totalQualifying',
  'totalNonQualifying',
];

/**
 * The columns of row 25 (total qualifying R&D): only the three qualifying ones carry values, the
 * form leaves its non-qualifying cells empty (crossed).
 */
export const PART_D_ROW_25_COLUMNS: readonly PartDColumn[] = [
  'israelQualifying',
  'abroadQualifying',
  'totalQualifying',
];

/** Where the R&D was done: the counterparty's country is Israel, or it is not. */
export type PartDLocation = 'ISRAEL' | 'ABROAD';

/**
 * How a business is related to the owner (`businesses.related_party_relation`; no relation, the
 * database NULL, is an unrelated party).
 */
export type RelatedPartyRelation =
  'PARENT' | 'SUBSIDIARY' | 'SISTER_COMPANY' | 'CONTROLLING_SHAREHOLDER' | 'RELATIVE' | 'OTHER';

/** The role of a business in the R&D of the owner (`businesses.rnd_role`; NULL is the default). */
export type RndRole = 'DIRECT' | 'KNOWLEDGE_ACQUISITION' | 'SUBCONTRACTOR' | 'LOANED_EMPLOYER';
