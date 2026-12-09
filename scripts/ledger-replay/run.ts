/**
 * Replays every charge of a local database under two versions of the code and reports what the
 * second would change. See docs/operations/ledger-replay.md.
 *
 *   yarn ledger:replay --source <local database> [--base origin/main] [--head HEAD]
 *   yarn ledger:replay compare <output dir>      # re-renders the report from a finished run
 */
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { compareCharge, compareSides } from './compare.js';
import {
  cloneName,
  createClone,
  databaseExists,
  dropClone,
  listOwners,
  prepareClone,
  readEntityNames,
  readFacts,
  readRecords,
  replayRoleTarget,
  type ServerTarget,
} from './database.js';
import { renderReport } from './report.js';
import { assertPortFree, ReplayServer } from './server.js';
import { snapshotSide } from './snapshot.js';
import type { ChargeFacts, ChargeOutcome } from './types.js';

const DEFAULT_ROOT = path.join(os.homedir(), 'accounter-backups', 'replay');

function log(message: string) {
  process.stderr.write(`[replay] ${message}\n`);
}

async function exec(
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv; logFile: string },
): Promise<string> {
  const out = createWriteStream(options.logFile, { flags: 'a' });
  out.write(`\n$ ${command} ${args.join(' ')}  (in ${options.cwd})\n`);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    child.stdout.on('data', chunk => {
      stdout += chunk;
      out.write(chunk);
    });
    child.stderr.pipe(out);
    child.once('error', reject);
    child.once('exit', code => {
      out.end();
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(
          new Error(`${command} ${args.join(' ')} failed (exit ${code}); see ${options.logFile}`),
        );
      }
    });
  });
}

/** The repository this script runs from, as its main checkout (not a worktree of it). */
async function repoRoot(logFile: string): Promise<string> {
  const common = await exec('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: process.cwd(),
    logFile,
  });
  return path.dirname(common);
}

function assertOutsideRepo(dir: string, root: string) {
  const relative = path.relative(root, path.resolve(dir));
  if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
    throw new Error(
      `Refusing to write the replay into the repository (${dir}): it holds the source's data. ` +
        `Leave --out unset (${DEFAULT_ROOT}) or point it outside ${root}.`,
    );
  }
}

/** A detached worktree of `ref`, installed and with the server built, cached by commit. */
async function ensureCheckout(params: {
  ref: string;
  root: string;
  cacheDir: string;
  logFile: string;
}): Promise<{ commit: string; dir: string; built: boolean }> {
  const { ref, root, cacheDir, logFile } = params;
  // Resolved where the command runs, so HEAD is the checkout it was run from.
  const commit = await exec('git', ['rev-parse', '--verify', `${ref}^{commit}`], {
    cwd: process.cwd(),
    logFile,
  });
  const dir = path.join(cacheDir, commit);
  if (!existsSync(dir)) {
    await mkdir(cacheDir, { recursive: true });
    await exec('git', ['worktree', 'add', '--detach', dir, commit], { cwd: root, logFile });
  }
  return { commit, dir, built: existsSync(path.join(dir, '.replay-built')) };
}

function postgresEnv(target: ServerTarget, database: string): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of ['ALLOW_REMOTE_DB', 'ALLOW_DEMO_SEED', 'ALLOW_DEMO_SEED_DATABASE', 'PGHOST']) {
    delete env[key];
  }
  return {
    ...env,
    ENFORCE_LOCAL_DB: '1',
    TEST_ENV_FILE: '/dev/null',
    POSTGRES_HOST: target.host,
    POSTGRES_PORT: String(target.port),
    POSTGRES_USER: target.user,
    POSTGRES_PASSWORD: target.password,
    POSTGRES_DB: database,
    POSTGRES_SSL: '0',
  };
}

async function writeNdjson<T>(file: string, items: Iterable<T>) {
  const out = createWriteStream(file);
  for (const item of items) {
    if (!out.write(`${JSON.stringify(item)}\n`)) {
      await new Promise(resolve => out.once('drain', resolve));
    }
  }
  await new Promise<void>((resolve, reject) =>
    out.end((error?: Error | null) => (error ? reject(error) : resolve())),
  );
}

async function readNdjson<T>(file: string): Promise<T[]> {
  const items: T[] = [];
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of lines) {
    if (line.trim()) {
      items.push(JSON.parse(line) as T);
    }
  }
  return items;
}

type Meta = {
  source: string;
  generatedAt: string;
  owners: string[];
  base: { ref: string; commit: string; restarts: number; seconds: number };
  head: { ref: string; commit: string; restarts: number; seconds: number };
};

async function runSide(params: {
  label: 'base' | 'head';
  ref: string;
  source: string;
  admin: ServerTarget;
  root: string;
  outDir: string;
  owners: string[] | null;
  keepClones: boolean;
  /** Reads what the base needs before the clone is unlocked. Only the base passes it. */
  beforePrepare?: (clone: string, owners: string[]) => Promise<void>;
  chargesByOwner: () => Map<string, string[]>;
}) {
  const { label, ref, source, admin, root, outDir } = params;
  const logFile = path.join(outDir, `${label}.log`);
  const started = Date.now();

  const checkout = await ensureCheckout({
    ref,
    root,
    cacheDir: path.join(DEFAULT_ROOT, 'checkouts'),
    logFile,
  });
  log(`${label}: ${ref} at ${checkout.commit.slice(0, 10)}`);

  const clone = cloneName(source, label);
  log(`${label}: cloning the source`);
  await createClone(admin, source, clone);
  try {
    const env = postgresEnv(admin, clone);
    if (!checkout.built) {
      log(`${label}: installing dependencies (first run of this commit)`);
      await exec('yarn', ['install', '--immutable'], { cwd: checkout.dir, env, logFile });
    }
    log(`${label}: running its migrations on the clone`);
    await exec('yarn', ['workspace', '@accounter-helper/migrations', 'migration:run'], {
      cwd: checkout.dir,
      env,
      logFile,
    });
    if (!checkout.built) {
      log(`${label}: building the server (first run of this commit)`);
      await exec('yarn', ['generate'], { cwd: checkout.dir, env, logFile });
      await exec('yarn', ['build:tools'], { cwd: checkout.dir, env, logFile });
      await exec('yarn', ['workspace', '@accounter/server', 'build'], {
        cwd: checkout.dir,
        env,
        logFile,
      });
      await writeFile(path.join(checkout.dir, '.replay-built'), `${checkout.commit}\n`);
    }

    const owners = await listOwners(admin, clone, params.owners);
    if (!owners.length) {
      throw new Error('No owners to replay: the source has no admin context for them.');
    }
    await params.beforePrepare?.(clone, owners);
    await prepareClone(admin, clone, owners);

    await assertPortFree();
    const server = new ReplayServer(checkout.dir, clone, replayRoleTarget(admin), logFile);
    log(`${label}: starting the server`);
    await server.start();
    let lastShown = 0;
    try {
      const { outcomes, sqlMissingInfoAvailable } = await snapshotSide({
        server,
        admin,
        database: clone,
        chargesByOwner: params.chargesByOwner(),
        onProgress: (done, total) => {
          if (done === total || Date.now() - lastShown > 15_000) {
            lastShown = Date.now();
            log(`${label}: ${done} of ${total} charges`);
          }
        },
      });
      if (!sqlMissingInfoAvailable) {
        log(`${label}: this version has no missing-info filter; skipping that comparison`);
      }
      await writeNdjson(path.join(outDir, `${label}.ndjson`), outcomes.values());
      return {
        ref,
        commit: checkout.commit,
        restarts: server.restarts,
        seconds: (Date.now() - started) / 1000,
        owners,
      };
    } finally {
      await server.stop();
    }
  } finally {
    if (!params.keepClones) {
      await dropClone(admin, source, clone);
    }
  }
}

async function compareAndReport(outDir: string, options: { appUrl: string; samples: number }) {
  const meta = JSON.parse(await readFile(path.join(outDir, 'meta.json'), 'utf8')) as Meta;
  const toMap = (items: ChargeOutcome[]) => new Map(items.map(item => [item.chargeId, item]));
  const base = toMap(await readNdjson<ChargeOutcome>(path.join(outDir, 'base.ndjson')));
  const head = toMap(await readNdjson<ChargeOutcome>(path.join(outDir, 'head.ndjson')));
  const stored = toMap(await readNdjson<ChargeOutcome>(path.join(outDir, 'stored.ndjson')));
  const facts = new Map(
    (await readNdjson<ChargeFacts>(path.join(outDir, 'facts.ndjson'))).map(fact => [
      fact.chargeId,
      fact,
    ]),
  );
  const entityNames = new Map(
    Object.entries(JSON.parse(await readFile(path.join(outDir, 'entities.json'), 'utf8'))),
  ) as Map<string, string>;

  const comparison = compareSides(base, head, facts);
  // Drift: the stored ledger against what the base generates, records only.
  const drift: string[] = [];
  for (const [chargeId, before] of stored) {
    const after = base.get(chargeId);
    if (!after || after.status !== 'ok') {
      continue;
    }
    const change = compareCharge(
      { ...before, missingInfo: null },
      {
        ...after,
        missingInfo: null,
        ledgerErrors: before.ledgerErrors,
        isBalanced: before.isBalanced,
      },
    );
    if (change?.kinds.includes('records_changed')) {
      drift.push(chargeId);
    }
  }

  const html = renderReport(
    {
      ...meta,
      charges: base.size,
      appUrl: options.appUrl,
      samplesPerKind: options.samples,
      entityNames,
      facts,
      drift,
    },
    comparison,
  );
  await writeFile(path.join(outDir, 'report.html'), html);
  await writeFile(path.join(outDir, 'changes.json'), JSON.stringify(comparison.changes, null, 1));
  await writeFile(path.join(outDir, 'shapes.json'), JSON.stringify(comparison.shapes, null, 2));
  await writeFile(path.join(outDir, 'parity.json'), JSON.stringify(comparison.parity, null, 1));
  const summary = {
    charges: base.size,
    changed: comparison.changes.length,
    byKind: comparison.countsByKind,
    accountsMoved: comparison.totals.length,
    parityMismatches: {
      base: comparison.parity.base?.length ?? null,
      head: comparison.parity.head?.length ?? null,
    },
    drift: drift.length,
    onlyInBase: comparison.onlyInBase.length,
    onlyInHead: comparison.onlyInHead.length,
  };
  await writeFile(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
  return summary;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      source: { type: 'string' },
      base: { type: 'string', default: 'origin/main' },
      head: { type: 'string', default: 'HEAD' },
      owners: { type: 'string' },
      out: { type: 'string' },
      'app-url': { type: 'string', default: 'https://www.accounter.tax' },
      samples: { type: 'string', default: '40' },
      'keep-clones': { type: 'boolean', default: false },
    },
  });
  const reportOptions = { appUrl: values['app-url']!, samples: Number(values.samples) };

  if (positionals[0] === 'compare') {
    const dir = positionals[1];
    if (!dir) {
      throw new Error('Usage: yarn ledger:replay compare <output dir>');
    }
    const summary = await compareAndReport(dir, reportOptions);
    log(
      `${summary.changed} of ${summary.charges} charges change; report: ${path.join(dir, 'report.html')}`,
    );
    return;
  }

  const source = values.source;
  if (!source) {
    throw new Error('Name the local database to replay: --source <name>.');
  }
  const admin: ServerTarget = {
    host: process.env.REPLAY_POSTGRES_HOST || 'localhost',
    port: Number(process.env.REPLAY_POSTGRES_PORT || 5432),
    user: process.env.REPLAY_POSTGRES_USER || 'postgres',
    password: process.env.REPLAY_POSTGRES_PASSWORD || 'postgres',
  };
  if (!(await databaseExists(admin, source))) {
    throw new Error(`There is no database "${source}" on ${admin.host}:${admin.port}.`);
  }

  const setupLog = path.join(os.tmpdir(), 'ledger-replay-setup.log');
  const root = await repoRoot(setupLog);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outDir = path.resolve(values.out ?? path.join(DEFAULT_ROOT, stamp));
  assertOutsideRepo(outDir, root);
  assertOutsideRepo(DEFAULT_ROOT, root);
  await mkdir(outDir, { recursive: true });
  const onlyOwners = values.owners ? values.owners.split(',').map(id => id.trim()) : null;

  let facts = new Map<string, ChargeFacts>();
  const chargesByOwner = () => {
    const byOwner = new Map<string, string[]>();
    for (const fact of facts.values()) {
      const list = byOwner.get(fact.ownerId) ?? [];
      list.push(fact.chargeId);
      byOwner.set(fact.ownerId, list);
    }
    return byOwner;
  };

  const base = await runSide({
    label: 'base',
    ref: values.base!,
    source,
    admin,
    root,
    outDir,
    owners: onlyOwners,
    keepClones: values['keep-clones']!,
    chargesByOwner,
    beforePrepare: async (clone, owners) => {
      facts = await readFacts(admin, clone, owners);
      log(`base: ${facts.size} charges of ${owners.length} owners`);
      const stored = await readRecords(admin, clone, owners);
      await writeNdjson(
        path.join(outDir, 'stored.ndjson'),
        [...facts.values()].map((fact): ChargeOutcome => ({
          chargeId: fact.chargeId,
          ownerId: fact.ownerId,
          status: 'ok',
          message: null,
          ledgerErrors: [],
          isBalanced: null,
          unbalanced: [],
          records: stored.get(fact.chargeId) ?? [],
          missingInfo: null,
          sqlMissingInfo: null,
        })),
      );
      await writeNdjson(path.join(outDir, 'facts.ndjson'), facts.values());
      await writeFile(
        path.join(outDir, 'entities.json'),
        JSON.stringify(Object.fromEntries(await readEntityNames(admin, clone))),
      );
    },
  });
  const head = await runSide({
    label: 'head',
    ref: values.head!,
    source,
    admin,
    root,
    outDir,
    owners: base.owners,
    keepClones: values['keep-clones']!,
    chargesByOwner,
  });

  const meta: Meta = {
    source,
    generatedAt: new Date().toISOString(),
    owners: base.owners,
    base: { ref: base.ref, commit: base.commit, restarts: base.restarts, seconds: base.seconds },
    head: { ref: head.ref, commit: head.commit, restarts: head.restarts, seconds: head.seconds },
  };
  await writeFile(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 2));
  const summary = await compareAndReport(outDir, reportOptions);
  log(
    `${summary.changed} of ${summary.charges} charges change. Report: ${path.join(outDir, 'report.html')}`,
  );
}

main().catch(error => {
  log((error as Error).message);
  process.exitCode = 1;
});
