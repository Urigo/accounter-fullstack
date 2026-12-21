/**
 * `yarn check:client` and `yarn check:server`: the local checks a change needs before it is
 * committed, run in order with one summary line per step.
 *
 * Every step's full output goes to `node_modules/.cache/check/<target>/<step>.log`. A failing step prints
 * that path and the few lines that say what went wrong, so a caller (often an AI agent) reads ten
 * lines instead of thousands. It stops at the first failure unless `--keep-going`.
 *
 * What it never does: start a database, set a database variable, or read a `.env` file. The
 * codegen it runs (`yarn generate:graphql`) reads no database. The server's `unit` vitest project
 * has a global setup that connects to the local `accounter_test` database and migrates it to this
 * checkout's latest migration (a warning only when it is down), which moves a database other
 * checkouts share: `--no-tests` skips it, and a shared database is the caller's business to lock.
 */
/* eslint-disable no-console */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  baseCandidates,
  CHECK_USAGE,
  describeVitest,
  EXCERPT_LINES,
  failureExcerpt,
  formatDuration,
  formatStepLine,
  lintableFiles,
  parseCheckArgs,
  parseVitestSummary,
  splitNul,
  withoutFrozenPackages,
  type CheckOptions,
  type ExcerptKind,
} from './options.js';

const repoRoot = join(import.meta.dirname, '../..');
// Per target: `check:client` and `check:server` share step names (codegen, vitest, ...), and a log
// that two runs write at once is unreadable.
function logDirectoryFor(target: string): string {
  return join(repoRoot, 'node_modules/.cache/check', target);
}

/** `base` is the ref that was actually used, which is not always the one that was asked for. */
type ChangedFiles = { base: string; mergeBase: string; files: string[] };

type Planned =
  | { type: 'run'; args: string[]; env?: Record<string, string>; detail?: string }
  /** Nothing to do: reported as a pass with the reason. */
  | { type: 'skip'; reason: string }
  /** The step cannot run, and why: reported as BLOCKED, with no log. The other steps still run. */
  | { type: 'blocked'; reason: string };

type Step = {
  id: string;
  kind: ExcerptKind;
  plan: (context: Context) => Planned;
};

type Context = {
  options: CheckOptions;
  changed: () => ChangedFiles;
};

function git(args: string[]): { ok: boolean; stdout: string } {
  const result = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 1 << 28 });
  return { ok: result.status === 0, stdout: result.stdout ?? '' };
}

/**
 * The files that differ from the base, committed or not: the working tree against the merge-base
 * of HEAD and the base (so changes that landed on the base since the branch started do not count),
 * plus untracked files. Deleted files are left out; there is nothing to check in them.
 */
function readChangedFiles(base: string): ChangedFiles {
  const resolved = baseCandidates(base).find(
    ref => git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).ok,
  );
  if (resolved === undefined) {
    throw new Error(
      `Cannot find the base "${base}". Fetch it (git fetch origin main) or pass --base <ref>.`,
    );
  }
  const mergeBase = git(['merge-base', 'HEAD', resolved]);
  if (!mergeBase.ok) {
    throw new Error(`HEAD and "${resolved}" share no history; pass --base <ref>.`);
  }
  const sha = mergeBase.stdout.trim();
  const tracked = git(['diff', '--name-only', '--no-relative', '--diff-filter=ACMR', '-z', sha]);
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z']);
  if (!tracked.ok || !untracked.ok) {
    throw new Error('git could not list the changed files.');
  }
  const files = [...new Set([...splitNul(tracked.stdout), ...splitNul(untracked.stdout)])]
    .filter(file => existsSync(join(repoRoot, file)))
    .sort();
  return { base: resolved, mergeBase: sha, files };
}

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

// --- Steps -------------------------------------------------------------------------------------

const codegen: Step = {
  id: 'codegen',
  kind: 'generic',
  // GraphQL codegen and the Relay compiler. It reads the schema typeDefs and the client documents;
  // it never connects to a database (the SQL codegen, `generate:sql`, is what does).
  plan: () => ({ type: 'run', args: ['generate:graphql'] }),
};

const clientTsc: Step = {
  id: 'tsc',
  kind: 'tsc',
  // A green vitest run does not mean tsc passes: tsc also type-checks the tests.
  plan: () => ({ type: 'run', args: ['tsc', '--noEmit', '-p', 'packages/client/tsconfig.json'] }),
};

const e2eTypecheck: Step = {
  id: 'e2e-typecheck',
  kind: 'tsc',
  // The e2e seed imports the server's sources, so this program needs what the server typecheck needs.
  plan: () => {
    const problem = serverSourcesProblem();
    return problem === null
      ? { type: 'run', args: ['workspace', '@accounter/client', 'e2e:typecheck'] }
      : { type: 'blocked', reason: problem };
  },
};

function vitestStep(project: 'client' | 'unit'): Step {
  return {
    id: 'vitest',
    kind: 'vitest',
    plan: ({ options, changed }) => {
      if (!options.related) {
        return { type: 'run', args: ['vitest', 'run', '--project', project] };
      }
      const { files, base } = changed();
      if (files.length === 0) {
        return {
          type: 'skip',
          reason: `no tests related to the change (nothing differs from ${base})`,
        };
      }
      return {
        type: 'run',
        args: ['vitest', 'related', '--run', '--passWithNoTests', '--project', project, ...files],
      };
    },
  };
}

const eslint: Step = {
  id: 'eslint',
  kind: 'lint',
  plan: ({ changed }) => {
    const files = lintableFiles(withoutFrozenPackages(changed().files));
    if (files.length === 0) {
      return { type: 'skip', reason: 'no changed files to lint' };
    }
    return {
      type: 'run',
      args: [
        'eslint',
        '--cache',
        '--cache-location',
        'node_modules/.cache/.eslintcache',
        '--no-warn-ignored',
        ...files,
      ],
      env: { NODE_OPTIONS: '--max-old-space-size=8192' },
      detail: plural(files.length, 'file'),
    };
  },
};

const prettier: Step = {
  id: 'prettier',
  kind: 'prettier',
  plan: ({ changed }) => {
    const files = withoutFrozenPackages(changed().files);
    if (files.length === 0) {
      return { type: 'skip', reason: 'no changed files to check' };
    }
    return {
      type: 'run',
      args: ['prettier', '--cache', '--check', '--ignore-unknown', ...files],
      detail: plural(files.length, 'file'),
    };
  },
};

const clientBuild: Step = {
  id: 'build',
  kind: 'tsc',
  plan: () => ({ type: 'run', args: ['workspace', '@accounter/client', 'build'] }),
};

/**
 * What a typecheck of the server's sources (or of anything that imports them, as the client's e2e
 * suite does) needs on disk. `yarn build:tools` builds the workspace packages the server imports
 * through their `dist`. Without them the typecheck fails with a wall of "cannot find module"
 * errors that say nothing about the change, so say so instead. The pgtyped types
 * (`__generated__/*.types.ts`) are git-ignored and need a database to generate; the same goes for
 * them.
 */
function serverSourcesProblem(): string | null {
  const serverPackage = JSON.parse(
    readFileSync(join(repoRoot, 'packages/server/package.json'), 'utf8'),
  ) as {
    dependencies?: Record<string, string>;
  };
  const unbuilt: string[] = [];
  for (const [name, range] of Object.entries(serverPackage.dependencies ?? {})) {
    if (!range.startsWith('workspace:')) {
      continue;
    }
    const directory = join(repoRoot, 'packages', name.replace('@accounter/', ''));
    const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as {
      main?: string;
    };
    if (manifest.main !== undefined && !existsSync(join(directory, manifest.main))) {
      unbuilt.push(name);
    }
  }
  if (unbuilt.length > 0) {
    return `not built: ${unbuilt.join(', ')}. Run \`yarn build:tools\` first.`;
  }

  const modulesDirectory = join(repoRoot, 'packages/server/src/modules');
  const missing: string[] = [];
  for (const module of readdirSync(modulesDirectory)) {
    const providers = join(modulesDirectory, module, 'providers');
    if (!existsSync(providers)) {
      continue;
    }
    for (const file of readdirSync(providers)) {
      if (!file.endsWith('.provider.ts')) {
        continue;
      }
      if (!readFileSync(join(providers, file), 'utf8').includes('@pgtyped/runtime')) {
        continue;
      }
      const generated = join(
        modulesDirectory,
        module,
        '__generated__',
        file.replace('.provider.ts', '.types.ts'),
      );
      if (!existsSync(generated)) {
        missing.push(`${module}/${file}`);
      }
    }
  }
  if (missing.length > 0) {
    return `the SQL types are not generated (${plural(missing.length, 'provider')}, e.g. ${missing[0]}). Run \`yarn generate\` against a local database first.`;
  }
  return null;
}

const serverTypecheck: Step = {
  id: 'typecheck',
  kind: 'tsc',
  plan: () => {
    const problem = serverSourcesProblem();
    return problem === null
      ? { type: 'run', args: ['workspace', '@accounter/server', 'typecheck'] }
      : { type: 'blocked', reason: problem };
  },
};

function stepsFor(options: CheckOptions): Step[] {
  const tests = options.noTests
    ? []
    : [vitestStep(options.target === 'client' ? 'client' : 'unit')];
  if (options.target === 'client') {
    return [
      codegen,
      clientTsc,
      e2eTypecheck,
      ...tests,
      eslint,
      prettier,
      ...(options.build ? [clientBuild] : []),
    ];
  }
  return [codegen, serverTypecheck, ...tests, eslint, prettier];
}

// --- Running -----------------------------------------------------------------------------------

// The step being run. It is started in its own process group, so that a signal to this runner (a
// timeout, a closed terminal, Ctrl-C) can be passed to yarn and everything under it. Otherwise they
// outlive the runner: a killed `check:server` kept migrating and testing against the shared
// database, and killed codegen left the generated files cleared.
let activeChild: ChildProcess | null = null;

function signalActiveChild(signal: NodeJS.Signals): void {
  const pid = activeChild?.pid;
  if (pid === undefined) {
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch {
    // Already gone.
  }
}

function forwardSignals(): void {
  for (const [signal, number] of [
    ['SIGINT', 2],
    ['SIGTERM', 15],
    ['SIGHUP', 1],
  ] as const) {
    process.on(signal, () => {
      signalActiveChild(signal);
      process.exit(128 + number);
    });
  }
  // Anything else that ends the runner (an uncaught error) still takes the step down with it.
  process.on('exit', () => signalActiveChild('SIGTERM'));
}

async function runCommand(
  args: string[],
  env: Record<string, string> | undefined,
  logFile: string,
): Promise<number> {
  const log = createWriteStream(logFile);
  log.write(`$ yarn ${args.join(' ')}\n\n`);
  const child = spawn('yarn', args, {
    cwd: repoRoot,
    // No colour: the log is read as text and parsed.
    env: { ...process.env, ...env, FORCE_COLOR: '0', NO_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  activeChild = child;
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  const code = await new Promise<number>(resolve => {
    child.on('error', error => {
      log.write(`\nCould not start yarn: ${error.message}\n`);
      resolve(127);
    });
    child.on('close', (status, signal) => resolve(status ?? (signal ? 128 : 1)));
  });
  activeChild = null;
  await new Promise<void>(resolve => log.end(resolve));
  return code;
}

/** `blocked`: could not run, so it was not checked; it still fails the run but does not stop it. */
type StepResult = { id: string; ok: boolean; blocked?: boolean; durationMs: number };

async function runStep(step: Step, context: Context): Promise<StepResult> {
  const started = Date.now();
  const elapsed = (): number => Date.now() - started;
  const logFile = join(logDirectoryFor(context.options.target), `${step.id}.log`);
  const planned = step.plan(context);

  if (planned.type === 'skip') {
    console.log(
      formatStepLine({ status: 'PASS', id: step.id, durationMs: 0, detail: planned.reason }),
    );
    return { id: step.id, ok: true, durationMs: 0 };
  }
  if (planned.type === 'blocked') {
    console.log(formatStepLine({ status: 'BLOCKED', id: step.id, durationMs: 0 }));
    console.log(`  ${planned.reason}`);
    return { id: step.id, ok: false, blocked: true, durationMs: 0 };
  }

  if (process.stdout.isTTY) {
    process.stdout.write(`      ${step.id} …\r`);
  }
  const code = await runCommand(planned.args, planned.env, logFile);
  if (process.stdout.isTTY) {
    process.stdout.write('\u001B[2K');
  }
  const output = readFileSync(logFile, 'utf8');
  const ok = code === 0;
  // A vitest run that printed no totals either found no related tests (and passed) or crashed
  // before any test ran: only the first is worth a detail, the excerpt explains the second.
  const vitestSummary = step.kind === 'vitest' ? parseVitestSummary(output) : null;
  const detail =
    step.kind === 'vitest'
      ? vitestSummary || ok
        ? describeVitest(vitestSummary)
        : undefined
      : planned.detail;
  console.log(
    formatStepLine({ status: ok ? 'PASS' : 'FAIL', id: step.id, durationMs: elapsed(), detail }),
  );
  if (!ok) {
    console.log(`  log: ${logFile}  (exit ${code})`);
    for (const line of failureExcerpt(step.kind, output, EXCERPT_LINES, repoRoot)) {
      console.log(`  | ${line}`);
    }
  }
  return { id: step.id, ok, durationMs: elapsed() };
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  let options: CheckOptions;
  try {
    options = parseCheckArgs(argv);
  } catch (error) {
    console.error((error as Error).message);
    const target = argv[0] === 'server' ? 'server' : 'client';
    console.error(`\n${CHECK_USAGE(target)}`);
    return 2;
  }
  if (options.help) {
    console.log(CHECK_USAGE(options.target));
    return 0;
  }

  forwardSignals();
  mkdirSync(logDirectoryFor(options.target), { recursive: true });
  let changedFiles: ChangedFiles | undefined;
  const context: Context = {
    options,
    changed: () => (changedFiles ??= readChangedFiles(options.base)),
  };

  const steps = stepsFor(options);
  const started = Date.now();
  const results: StepResult[] = [];
  for (const step of steps) {
    let result: StepResult;
    try {
      result = await runStep(step, context);
    } catch (error) {
      console.log(formatStepLine({ status: 'FAIL', id: step.id, durationMs: 0 }));
      console.log(`  ${(error as Error).message}`);
      result = { id: step.id, ok: false, durationMs: 0 };
    }
    results.push(result);
    if (!result.ok && !result.blocked && !options.keepGoing) {
      break;
    }
  }

  const failed = results.filter(result => !result.ok && !result.blocked).map(result => result.id);
  const blocked = results.filter(result => result.blocked).map(result => result.id);
  const notRun = steps.length - results.length;
  const total = formatDuration(Date.now() - started);
  const name = `check:${options.target}`;
  if (failed.length === 0 && blocked.length === 0) {
    console.log(`${name} PASSED in ${total}`);
    return 0;
  }
  const skipped =
    notRun > 0 ? `; ${plural(notRun, 'step')} not run (--keep-going runs them all)` : '';
  const unchecked =
    blocked.length > 0
      ? `${failed.length > 0 ? '; ' : ''}BLOCKED, not checked: ${blocked.join(', ')}`
      : '';
  const verdict = failed.length > 0 ? 'FAILED' : 'INCOMPLETE';
  console.log(`${name} ${verdict} in ${total}: ${failed.join(', ')}${unchecked}${skipped}`);
  return 1;
}

process.exitCode = await main();
