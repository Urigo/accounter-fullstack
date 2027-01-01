/**
 * The settings of a year's financial statements, as the server stores and validates them
 * (`packages/server/src/modules/financial-statements/helpers/settings.helper.ts`,
 * `docs/financial-statements/spec.md`). They travel through GraphQL as a JSON string, so the client
 * keeps its own copy of the shape.
 */

export type StatementSide = 'debit' | 'credit';

/**
 * How a row that sends its other-sign balances elsewhere decides what moves: each account by its
 * own balance (the default), or the row as a whole when the net of its accounts changes side.
 */
export type SplitBy = 'account' | 'net';

/** A row of an item's note table, with template nodes of its own. */
export type StatementNoteRow = {
  key: string;
  label: string;
  nodeIds: string[];
  /** The item or note row of the same statement that takes the balances of the other sign. */
  splitBySignTo?: string;
  /** Only with `splitBySignTo` */
  splitBy?: SplitBy;
};

export type StatementHeadingRow = { kind: 'heading'; key: string; label: string };

export type StatementItemRow = {
  kind: 'item';
  key: string;
  label: string;
  labelWhenNegative?: string;
  side: StatementSide;
  /** IDs of the template nodes the item adds up. */
  nodeIds: string[];
  splitBySignTo?: string;
  splitBy?: SplitBy;
  noteKey?: string;
  noteRows?: StatementNoteRow[];
  alwaysShow?: boolean;
};

export type StatementSumRow = {
  kind: 'subtotal' | 'total';
  key: string;
  /** A subtotal may have none: it prints as a figure alone. A total needs one. */
  label: string;
  labelWhenNegative?: string;
  side: StatementSide;
  terms: { key: string; sign: 1 | -1 }[];
  /** Only on a subtotal: it prints when more than one of the rows it adds up prints */
  onlyWithSeveralRows?: boolean;
};

export type StatementRow = StatementHeadingRow | StatementItemRow | StatementSumRow;

export type StatementTextBlock = { type: 'text'; body: string };
export type StatementBreakdownBlock = { type: 'breakdown'; itemKey: string };
export type TableHeaderGroup = { label: string; span: number };
export type StatementTableBlock = {
  type: 'table';
  columns: string[];
  rows: string[][];
  /** The last row is the table's total */
  totalRow?: boolean;
  /** A second header level above the columns; the spans add up to the number of columns */
  headerGroups?: TableHeaderGroup[];
};
export type StatementNoteBlock = StatementTextBlock | StatementBreakdownBlock | StatementTableBlock;

export type StatementNote = {
  key: string;
  title: string;
  reviewed: boolean;
  blocks: StatementNoteBlock[];
};

export const STATEMENT_KEYS = ['balanceSheet', 'profitAndLoss'] as const;
export type StatementKey = (typeof STATEMENT_KEYS)[number];

export type RetainedEarningsLabels = {
  opening: string;
  profit: string;
  loss: string;
  dividend: string;
  closing: string;
};

export type RetainedEarningsSettings = {
  title: string;
  balanceSheetKey: string;
  profitKey: string;
  /** Balance sheet template nodes whose movement in the year is the dividend. */
  dividendNodeIds: string[];
  labels: RetainedEarningsLabels;
  /** Default true: the dividend prints in brackets; false: as a plain figure */
  dividendInBrackets?: boolean;
};

export type AuditorReportSettings = {
  title: string;
  body: string;
  signerName: string;
  signerTitle: string;
  /** yyyy-mm-dd */
  date: string | null;
  /** Default false: a line for the auditor to sign on */
  signatureLine?: boolean;
};

/** The captions of the document that the settings can replace */
export const TITLE_KEYS = [
  'document',
  'balanceSheet',
  'profitAndLoss',
  'notes',
  'contents',
  'note',
  'currency',
] as const;
export type TitleKey = (typeof TITLE_KEYS)[number];

/** How zero prints beside a figure of the other year */
export type ZeroText = '0' | '-';
export const ZERO_TEXT_KEYS = ['statements', 'notes'] as const;
export type ZeroTextKey = (typeof ZERO_TEXT_KEYS)[number];

export type StatementsSettings = {
  version: 1;
  /** A dynamic report template name per statement; null for the year's own. */
  templates: Record<StatementKey, string | null>;
  statements: Record<StatementKey, StatementRow[]>;
  retainedEarnings: RetainedEarningsSettings | null;
  notes: StatementNote[];
  comparatives: 'auto' | 'none';
  company: { nameOverride: string | null };
  approval: { date: string | null; signatories: { name: string; title: string }[] };
  auditorReport: AuditorReportSettings;
  /** The remark prints as a footnote of the row; with none, the row has no footnote */
  priorOverrides: Record<string, { amount: number; remark?: string }>;
  /** Captions that replace the document's own; one left out keeps the default */
  titles?: Partial<Record<TitleKey, string>>;
  /** The line under each statement: left out, the standard line; an empty string, no line */
  texts?: { integralNotesLine?: string };
  /** '-' when left out */
  zeroText?: Partial<Record<ZeroTextKey, ZeroText>>;
};

/** A node of a dynamic report template: a heading, or an account under one. */
export type TemplateNode = {
  id: string;
  parent: string;
  /** The label shown for it: its Hebrew text when it has one. */
  label: string;
  /** Its name in the dynamic report, when that is not the label: the report shows a node's text. */
  name?: string;
  /**
   * On a heading with a rule for the accounts whose balance is on one side: the heading they are
   * shown under instead. Which accounts that heading holds depends on the year's balances.
   */
  sendsTo?: string;
  /** True for a heading, false for an account. */
  isHeading: boolean;
};

/** The nodes of the template each statement is built from; null when it has none, or none loaded. */
export type StatementTemplateNodes = Record<StatementKey, readonly TemplateNode[] | null>;
