/**
 * The files a tax-report replay writes. They hold real figures when the source is a copy of
 * production, so they are written outside the repo and never committed.
 */

/** `2024` for an annual report, `2024-03` for a monthly one. */
export type Period = string;

/** What one version of the code returned for one report of one business and period. */
export type ReportOutcome = {
  ownerId: string;
  /** The report's key, as `--reports` names it. */
  report: string;
  period: Period;
  /**
   * - `ok`: the report was produced. `data` is the GraphQL response, shaped for comparison.
   * - `error`: the query failed, or the server died on it. `message` says how.
   * - `unavailable`: this version's API has no such report.
   */
  status: 'ok' | 'error' | 'unavailable';
  message: string | null;
  data: unknown;
  /** Fields of the replay's query that this version's API does not have, as `a.b.c` paths. */
  skippedFields: string[];
  milliseconds: number;
};

export type SideMeta = {
  ref: string;
  commit: string;
  restarts: number;
  seconds: number;
};

export type Meta = {
  source: string;
  generatedAt: string;
  owners: { id: string; name: string }[];
  reports: string[];
  fromYear: number | null;
  toYear: number | null;
  base: SideMeta;
  head: SideMeta;
};

export type Scalar = string | number | boolean | null;

export type Difference = {
  /** Where in the report, e.g. `summary.totalVat` or `income[INV-12].localVat`. */
  path: string;
  /** `changed`: both versions have the line. `only_base` / `only_head`: one of them does. */
  kind: 'changed' | 'only_base' | 'only_head';
  base: Scalar | undefined;
  head: Scalar | undefined;
  /** head minus base, when both are numbers. */
  delta: number | null;
};

export type ComparisonStatus =
  /** Both versions produced it, with the same content. */
  | 'unchanged'
  /** Both versions produced it, and the content differs. */
  | 'changed'
  /** The base produced it and the head fails. */
  | 'broken'
  /** The base fails and the head produces it. */
  | 'fixed'
  /** Both fail, with different errors. */
  | 'error_changed'
  /** Both fail the same way. Not a difference. */
  | 'failing'
  /** Only one version's API has the report. */
  | 'only_base'
  | 'only_head'
  /** Neither version's API has the report. Not a difference. */
  | 'unavailable';

export type ReportComparison = {
  ownerId: string;
  report: string;
  period: Period;
  status: ComparisonStatus;
  baseMessage: string | null;
  headMessage: string | null;
  differences: Difference[];
  /** Fields only one version's API has. They are not compared line by line. */
  fieldsOnlyInBase: string[];
  fieldsOnlyInHead: string[];
};

/** The statuses that count as a difference between the two versions. */
export const DIFFERENT: ReadonlySet<ComparisonStatus> = new Set([
  'changed',
  'broken',
  'fixed',
  'error_changed',
  'only_base',
  'only_head',
]);
