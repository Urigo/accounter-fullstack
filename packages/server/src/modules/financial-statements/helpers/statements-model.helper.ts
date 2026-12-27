/**
 * The annual financial statements as a document: what `buildStatements` computes from the books
 * and the settings, and what a screen prints (`docs/financial-statements/spec.md`). Everything a
 * reader sees is here, so a finalized copy can be stored as it is.
 */

/** A printed amount. */
export type Figure = {
  /** the amount in shekels, with agorot; positive on the row's own side */
  exact: number;
  /** `exact` rounded to whole shekels, half away from zero */
  shown: number;
  /** how it prints: "1,234", "(1,234)" on the other side of its row, "-" for zero */
  text: string;
};

export type ModelRowKind = 'heading' | 'item' | 'subtotal' | 'total' | 'noteRow';

export type ModelRow = {
  key: string;
  kind: ModelRowKind;
  label: string;
  /** the number of the note that details the row, when that note prints */
  noteNumber: number | null;
  /** null for a heading, and for every row of a statement that has no template */
  current: Figure | null;
  /** null as `current`, and when the prior year is not printed */
  prior: Figure | null;
  /** the marker of the footnote that belongs to the row */
  footnote: string | null;
};

export type ModelBlock =
  | { type: 'text'; paragraphs: string[] }
  | { type: 'table'; columns: string[]; rows: string[][] }
  | { type: 'breakdown'; rows: ModelRow[]; total: ModelRow };

export type ModelNote = { key: string; number: number; title: string; blocks: ModelBlock[] };

export type CheckStatus = 'PASS' | 'FAIL' | 'INFO';

export type ModelCheck = {
  key: string;
  status: CheckStatus;
  /** one sentence */
  message: string;
  /** one sentence per offender, naming the account or the row */
  details: string[];
};

export type PriorSource = 'finalized' | 'books' | 'none';

export type StatementsTitles = {
  document: string;
  balanceSheet: string;
  profitAndLoss: string;
  notes: string;
  contents: string;
  note: string;
  currency: string;
};

export type StatementsModel = {
  version: 1;
  ownerId: string;
  year: number;
  /** yyyy-mm-dd */
  periodEnd: string;
  /** yyyy-mm-dd */
  priorPeriodEnd: string;
  company: { name: string; registrationNumber: string | null };
  /** the names of the dynamic report templates the statements were built from */
  templates: { balanceSheet: string | null; profitAndLoss: string | null };
  /** false when the settings turn the comparatives off, or the prior year has no figure at all */
  hasComparatives: boolean;
  /** where the prior column comes from */
  priorSource: PriorSource;
  titles: StatementsTitles;
  /** the sections that print, in order */
  contents: { key: string; title: string }[];
  balanceSheet: { rows: ModelRow[] };
  profitAndLoss: { rows: ModelRow[] };
  retainedEarnings: { title: string; rows: ModelRow[] } | null;
  notes: ModelNote[];
  /** null when the auditor's report has no text */
  auditorReport: {
    title: string;
    paragraphs: string[];
    signerName: string;
    signerTitle: string;
    date: string | null;
  } | null;
  approval: { date: string | null; signatories: { name: string; title: string }[] };
  footnotes: { marker: string; text: string }[];
  checks: ModelCheck[];
};

export const STATEMENTS_MODEL_VERSION = 1;

/** The captions of the document that are the same for every business. */
export const STATEMENTS_CAPTIONS = {
  document: 'דוחות כספיים',
  balanceSheet: 'מאזן',
  profitAndLoss: 'דוח רווח והפסד',
  notes: 'ביאורים לדוחות הכספיים',
  contents: 'תוכן העניינים',
  note: 'ביאור',
  auditorReport: 'דוח רואה החשבון המבקר',
  /** the total row under the rows of a note breakdown */
  total: 'סה"כ',
} as const;

/** The caption of the amounts' currency: new shekels in Hebrew, any other currency by its code. */
export function currencyCaption(currency: string | null | undefined): string {
  return !currency || currency === 'ILS' ? 'ש"ח' : currency;
}

/** The keys of the document's sections, as the table of contents lists them. */
export const SECTION_KEYS = {
  auditorReport: 'auditorReport',
  balanceSheet: 'balanceSheet',
  profitAndLoss: 'profitAndLoss',
  notes: 'notes',
} as const;

/** The keys of the rows of the retained earnings movement. */
export const RETAINED_EARNINGS_ROW_KEYS = {
  opening: 'retainedEarningsMovement.opening',
  profit: 'retainedEarningsMovement.profit',
  dividend: 'retainedEarningsMovement.dividend',
  closing: 'retainedEarningsMovement.closing',
} as const;
