/**
 * Arguments, file filters and output summaries for `yarn check:client` and `yarn check:server`
 * (`./cli.ts`).
 *
 * Kept free of side effects (no processes, no file system), so the unit test exercises it without
 * a database, a build or a git checkout.
 */
import { parseArgs } from 'node:util';

export const CHECK_TARGETS = ['client', 'server'] as const;
export type CheckTarget = (typeof CHECK_TARGETS)[number];

export const DEFAULT_BASE = 'origin/main';

/** Failure excerpts are cut to about this many lines: the point is a short read. */
export const EXCERPT_LINES = 30;

/**
 * The refs to try, in order, for the base. Only the default base falls back (a clone with no
 * `origin/main` still has a `main`): a ref the caller named that does not resolve is an error, not
 * a quiet comparison against a different, often stale, ref.
 */
export function baseCandidates(base: string): string[] {
  return base === DEFAULT_BASE ? [base, 'main'] : [base];
}

export type CheckOptions = {
  target: CheckTarget;
  /** Run every step even after one fails. */
  keepGoing: boolean;
  /** Skip the vitest step (the server's unit project writes to the shared test database). */
  noTests: boolean;
  /** Client only: also run the production build. */
  build: boolean;
  /** Run only the tests related to the files changed against `base`. */
  related: boolean;
  /** What "changed" is measured against: ESLint, Prettier and `related` all use it. */
  base: string;
  help: boolean;
};

export const CHECK_USAGE = (target: CheckTarget): string => {
  const isClient = target === 'client';
  return [
    `yarn check:${target}  [options]`,
    '',
    isClient
      ? 'Runs what a client change needs before it is committed: GraphQL + Relay codegen, tsc,'
      : 'Runs what a server change needs before it is committed: GraphQL codegen, the typecheck,',
    isClient
      ? 'the e2e typecheck, the client vitest project, then ESLint and Prettier on the changed files.'
      : 'the unit tests related to the change, then ESLint and Prettier on the changed files.',
    'Stops at the first failure. Each step prints one line; full output goes to a log file whose',
    'path is printed only for a failing step.',
    '',
    'Options:',
    '  --keep-going        Run every step even after one fails.',
    ...(isClient
      ? [
          '  --build             Also run the production build (yarn workspace @accounter/client build).',
        ]
      : []),
    ...(isClient
      ? [
          '  --related           Run only the client tests related to the files changed against the base.',
        ]
      : ['  --full              Run every unit test, not just the ones related to the change.']),
    `  --changed <base>    Same as --related, measured against <base> (default ${DEFAULT_BASE}).`,
    `  --base <ref>        What "changed" means for ESLint, Prettier and related tests (default ${DEFAULT_BASE}).`,
    target === 'server'
      ? '  --no-tests          Skip the unit tests: their setup migrates the local accounter_test database.'
      : '  --no-tests          Skip the vitest step.',
    '  -h, --help          Show this help.',
  ].join('\n');
};

export function parseCheckArgs(argv: readonly string[]): CheckOptions {
  const [target, ...rest] = argv;
  if (target !== 'client' && target !== 'server') {
    throw new Error(`The first argument is the target, one of: ${CHECK_TARGETS.join(', ')}.`);
  }
  const { values } = parseArgs({
    args: [...rest],
    allowPositionals: false,
    options: {
      'keep-going': { type: 'boolean', default: false },
      build: { type: 'boolean', default: false },
      'no-tests': { type: 'boolean', default: false },
      related: { type: 'boolean', default: false },
      full: { type: 'boolean', default: false },
      changed: { type: 'string' },
      base: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.build && target !== 'client') {
    throw new Error(
      '--build is a client option: the server build is `yarn build:tools` + `yarn workspace @accounter/server build`.',
    );
  }
  if (values.full && target !== 'server') {
    throw new Error(
      '--full is a server option: the client runs its whole suite unless you pass --related.',
    );
  }
  if (values.full && (values.related || values.changed !== undefined)) {
    throw new Error('--full and --related/--changed contradict each other.');
  }
  if (values.changed !== undefined && values.base !== undefined && values.changed !== values.base) {
    throw new Error('--changed <base> and --base <ref> name different bases; pass one of them.');
  }
  const base = values.changed ?? values.base ?? DEFAULT_BASE;
  if (base.trim() === '' || base.startsWith('-')) {
    throw new Error(`"${base}" is not a git ref to compare against.`);
  }

  // The server runs the tests related to the change unless told otherwise: its unit project spans
  // the whole repo's scripts and packages, which is not a check to repeat by hand.
  const related =
    target === 'server' ? !values.full : !!values.related || values.changed !== undefined;

  return {
    target,
    keepGoing: !!values['keep-going'],
    build: !!values.build,
    noTests: !!values['no-tests'],
    related,
    base,
    help: !!values.help,
  };
}

const LINTABLE = /\.(?:[cm]?[jt]sx?|graphql|gql)$/;

/** What ESLint has a config for. It ignores generated and frozen paths on its own. */
export function lintableFiles(files: readonly string[]): string[] {
  return files.filter(file => LINTABLE.test(file));
}

/** Frozen packages are never linted or formatted by the repo's own scripts either. */
const FROZEN_PREFIXES = [
  'packages/old-accounter/',
  'packages/hashavshevet-mesh/',
  'packages/payper-mesh/',
];

export function withoutFrozenPackages(files: readonly string[]): string[] {
  return files.filter(file => !FROZEN_PREFIXES.some(prefix => file.startsWith(prefix)));
}

/** Splits `git ... -z` output. */
export function splitNul(output: string): string[] {
  return output.split('\0').filter(entry => entry !== '');
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001B\[[\d;?]*[ -/]*[@-~]/g;

export function stripAnsi(text: string): string {
  return text.replaceAll(ANSI, '');
}

export type VitestCounts = { total: number; passed: number; failed: number; skipped: number };
export type VitestSummary = { files: VitestCounts; tests: VitestCounts };

function parseCounts(line: string): VitestCounts | null {
  const total = /\((\d+)\)\s*$/.exec(line.trim());
  if (!total) {
    return null;
  }
  const count = (word: string): number => {
    const match = new RegExp(String.raw`(\d+)\s+${word}\b`).exec(line);
    return match ? Number(match[1]) : 0;
  };
  return {
    total: Number(total[1]),
    passed: count('passed'),
    failed: count('failed'),
    skipped: count('skipped') + count('todo'),
  };
}

/** Reads the `Test Files` and `Tests` totals from a vitest run. */
export function parseVitestSummary(output: string): VitestSummary | null {
  const lines = stripAnsi(output).split('\n');
  const filesLine = lines.findLast(line => /^\s*Test Files\s/.test(line));
  const testsLine = lines.findLast(line => /^\s*Tests\s/.test(line));
  const files = filesLine ? parseCounts(filesLine) : null;
  const tests = testsLine ? parseCounts(testsLine) : null;
  return files && tests ? { files, tests } : null;
}

export function describeVitest(summary: VitestSummary | null): string {
  if (!summary) {
    return 'no related tests';
  }
  const { files, tests } = summary;
  if (files.failed > 0 || tests.failed > 0) {
    return `${files.failed}/${files.total} files failed, ${tests.failed}/${tests.total} tests failed`;
  }
  const skipped = tests.skipped > 0 ? ` (${tests.skipped} skipped)` : '';
  return `${files.total} files, ${tests.total} tests${skipped}`;
}

export function formatDuration(milliseconds: number): string {
  const seconds = milliseconds / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  const rounded = Math.round(seconds);
  const minutes = Math.floor(rounded / 60);
  return `${minutes}m${String(rounded % 60).padStart(2, '0')}s`;
}

export function formatStepLine(parts: {
  status: 'PASS' | 'FAIL' | 'BLOCKED';
  id: string;
  durationMs: number;
  detail?: string | undefined;
}): string {
  const line = `${parts.status.padEnd(4)}  ${parts.id.padEnd(14)} ${formatDuration(parts.durationMs).padStart(7)}`;
  return parts.detail ? `${line}  ${parts.detail}` : line;
}

export type ExcerptKind = 'vitest' | 'tsc' | 'lint' | 'prettier' | 'generic';

function nonBlank(lines: readonly string[]): string[] {
  return lines.filter(line => line.trim() !== '');
}

function capped(lines: readonly string[], max: number): string[] {
  if (lines.length <= max) {
    return [...lines];
  }
  return [...lines.slice(0, max - 1), `… ${lines.length - (max - 1)} more lines in the log`];
}

const FAIL_LINE = /^\s*FAIL\s+\S/;
const SEPARATOR = /^\s*⎯{3,}/;

/** Starts the report of an error no test threw: vitest prints it under "Unhandled Errors". */
const UNHANDLED_HEADER = /^\s*⎯+\s+Unhandled (?:Rejection|Exception|Error)\s+⎯+/;
const SUMMARY_LINE = /^\s*(?:Test Files|Tests|Errors)\s/;
const VITEST_BOILERPLATE = /^\s*(?:This error originated|Vitest caught|This might cause)/;
const LOCATION_LINE = /^\s*❯\s+\S+:\d+:\d+/;
// The "- Expected / + Received" legend is not part of the diff itself.
const DIFF_LINE = /^\s*[-+]\s+(?!Expected\b|Received\b)/;

/** One failure's report, from its `FAIL` (or unhandled-error) line to the next separator. */
function vitestBlocks(lines: readonly string[]): string[][] {
  const blocks: string[][] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    const unhandled = UNHANDLED_HEADER.test(line);
    if (FAIL_LINE.test(line) || unhandled) {
      current = [unhandled ? line.replaceAll('⎯', '').trim() : line.trim()];
      blocks.push(current);
    } else if (SEPARATOR.test(line) || SUMMARY_LINE.test(line)) {
      current = null;
    } else if (
      current !== null &&
      !line.includes('node_modules') &&
      !VITEST_BOILERPLATE.test(line)
    ) {
      current.push(line);
    }
  }
  return blocks;
}

/**
 * Which lines of a failure to show first (`core`): its name, the start of its message and where it
 * was thrown. `extras` are spent from what is left, a diff before a code frame.
 */
function rankBlock(block: readonly string[]): { core: number[]; extras: number[] } {
  const firstBlank = block.findIndex((line, index) => index > 0 && line.trim() === '');
  const messageEnd = Math.min(firstBlank === -1 ? block.length : firstBlank, 3);
  const core = Array.from({ length: messageEnd }, (_, index) => index);
  const location = block.findIndex(line => LOCATION_LINE.test(line));
  if (location !== -1 && !core.includes(location)) {
    core.push(location);
  }
  const extras = block
    .map((_, index) => index)
    .filter(index => !core.includes(index) && block[index]!.trim() !== '')
    .sort(
      (a, b) => Number(!DIFF_LINE.test(block[a]!)) - Number(!DIFF_LINE.test(block[b]!)) || a - b,
    );
  return { core, extras };
}

/**
 * Every failure gets a share of the lines, not just the first one: a suite that failed to import
 * must not hide the assertion diffs after it. Then the totals, which include the unhandled errors.
 */
function vitestExcerpt(lines: readonly string[], max: number): string[] {
  const footer = lines.filter(line => SUMMARY_LINE.test(line)).map(line => line.trim());
  const blocks = vitestBlocks(lines);
  if (blocks.length === 0) {
    // A crash before any test ran (a missing setup file): the tail says why.
    return capped(nonBlank(lines).slice(-max), max);
  }

  // Two lines are kept back: the gap above the totals and "N more failures".
  const budget = Math.max(max - footer.length - 2, 1);
  const shown = blocks.slice(0, budget);
  const ranked = shown.map(rankBlock);
  const coreTotal = ranked.reduce((sum, { core }) => sum + core.length, 0);
  const coreShare = Math.max(1, Math.floor(budget / shown.length));
  const picks = ranked.map(({ core }) => (coreTotal <= budget ? core : core.slice(0, coreShare)));
  let left = budget - picks.reduce((sum, pick) => sum + pick.length, 0);
  for (const [position, { extras }] of ranked.entries()) {
    const taken = extras.slice(0, Math.max(0, Math.floor(left / (shown.length - position))));
    picks[position] = [...picks[position]!, ...taken];
    left -= taken.length;
  }

  const out = shown.flatMap((block, position) =>
    [...picks[position]!].sort((a, b) => a - b).map(index => block[index]!),
  );
  if (blocks.length > shown.length) {
    out.push(`… and ${blocks.length - shown.length} more failures in the log`);
  }
  return [...out, '', ...footer];
}

function matching(lines: readonly string[], pattern: RegExp, max: number): string[] {
  const hits = lines.map(line => line.trim()).filter(line => pattern.test(line));
  return hits.length === 0 ? nonBlank(lines).slice(-max) : capped(hits, max);
}

/**
 * ESLint's stylish output is a file name followed by its indented problems. Keep the files that
 * have an error (warnings do not fail a run), whole, since a problem line alone does not say where
 * it is, and end with the `✖ N problems` line.
 */
function lintExcerpt(lines: readonly string[], max: number): string[] {
  const blocks: string[][] = [];
  for (const line of nonBlank(lines)) {
    if (line.startsWith('$ yarn') || line.startsWith('✖')) {
      continue;
    }
    if (/^\s/.test(line)) {
      blocks.at(-1)?.push(line);
    } else {
      blocks.push([line]);
    }
  }
  const withErrors = blocks.filter(block => block.some(line => /\berror\b/.test(line.slice(1))));
  if (withErrors.length === 0) {
    // A crash (a bad config, a parse failure of the config itself): the tail says why.
    return nonBlank(lines).slice(-max);
  }
  const summary = lines.findLast(line => line.startsWith('✖'));
  const body = withErrors.flatMap(block =>
    block.filter(line => !/^\s+\d+:\d+\s+warning\b/.test(line)),
  );
  return [...capped(body, summary ? max - 1 : max), ...(summary ? [summary] : [])];
}

/**
 * The short read of a failed step: the last ~30 lines that say what went wrong, taken from the
 * step's full output (which stays in its log file). `root` is stripped from absolute paths.
 */
export function failureExcerpt(
  kind: ExcerptKind,
  output: string,
  max: number = EXCERPT_LINES,
  root?: string,
): string[] {
  let text = stripAnsi(output).replaceAll('\r', '');
  if (root !== undefined && root !== '') {
    text = text.replaceAll(`${root.replace(/\/$/, '')}/`, '');
  }
  const lines = text.split('\n');
  switch (kind) {
    case 'vitest': {
      return vitestExcerpt(lines, max);
    }
    case 'tsc': {
      return matching(lines, /error TS\d+/, max);
    }
    case 'prettier': {
      return matching(lines, /^\[(?:warn|error)\]/, max);
    }
    case 'lint': {
      return lintExcerpt(lines, max);
    }
    default: {
      return nonBlank(lines).slice(-max);
    }
  }
}
