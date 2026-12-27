/**
 * The settings of a year's financial statements, as the server stores and validates them
 * (`packages/server/src/modules/financial-statements/helpers/settings.helper.ts`,
 * `docs/financial-statements/spec.md`). They travel through GraphQL as a JSON string, so the client
 * keeps its own copy of the shape.
 */

export type StatementSide = 'debit' | 'credit';

/** A row of an item's note table, with template nodes of its own. */
export type StatementNoteRow = {
  key: string;
  label: string;
  nodeIds: string[];
  /** The item or note row of the same statement that takes the balances of the other sign. */
  splitBySignTo?: string;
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
  noteKey?: string;
  noteRows?: StatementNoteRow[];
  alwaysShow?: boolean;
};

export type StatementSumRow = {
  kind: 'subtotal' | 'total';
  key: string;
  label: string;
  labelWhenNegative?: string;
  side: StatementSide;
  terms: { key: string; sign: 1 | -1 }[];
};

export type StatementRow = StatementHeadingRow | StatementItemRow | StatementSumRow;

export type StatementTextBlock = { type: 'text'; body: string };
export type StatementBreakdownBlock = { type: 'breakdown'; itemKey: string };
export type StatementTableBlock = { type: 'table'; columns: string[]; rows: string[][] };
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
};

export type AuditorReportSettings = {
  title: string;
  body: string;
  signerName: string;
  signerTitle: string;
  /** yyyy-mm-dd */
  date: string | null;
};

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
  priorOverrides: Record<string, { amount: number; remark: string }>;
};

/** A node of a dynamic report template: a heading, or an account under one. */
export type TemplateNode = {
  id: string;
  parent: string;
  /** The label shown for it: its Hebrew text when it has one. */
  label: string;
  /** True for a heading, false for an account. */
  isHeading: boolean;
};

/** The nodes of the template each statement is built from; null when it has none, or none loaded. */
export type StatementTemplateNodes = Record<StatementKey, readonly TemplateNode[] | null>;
