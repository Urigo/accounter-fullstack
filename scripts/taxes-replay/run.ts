/**
 * Produces every tax report of a local database under two versions of the code and reports where
 * their figures differ. See docs/operations/taxes-replay.md.
 *
 *   yarn taxes:replay --source <local database> [--base origin/main] [--head HEAD]
 *   yarn taxes:replay compare <output dir>      # re-renders the report from a finished run
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  assertOutsideRepo,
  DEFAULT_ROOT,
  ensureCheckout,
  migrateAndBuild,
  postgresEnv,
  repoRoot,
} from '../ledger-replay/checkout.js';
import {
  cloneName,
  createClone,
  databaseExists,
  dropClone,
  listOwners,
  prepareReadOnlyClone,
  readActivityRanges,
  readEntityNames,
  readOnlyRoleTarget,
  type ServerTarget,
} from '../ledger-replay/database.js';
import { assertPortFree, ReplayServer } from '../ledger-replay/server.js';
import { compareSides } from './compare.js';
import { renderHtml, renderText, summarizeComparisons } from './format.js';
import {
  compareOptions,
  periodsBetween,
  REPORTS,
  selectReports,
  type ReportDefinition,
} from './reports.js';
import { snapshotSide, type ReportRequest } from './snapshot.js';
import type { Meta, ReportOutcome, SideMeta } from './types.js';

const OUT_ROOT = path.join(DEFAULT_ROOT, 'taxes');

function log(message: string) {
  process.stderr.write(`[replay] ${message}\n`);
}

type Plan = {
  owners: { id: string; name: string }[];
  requests: ReportRequest[];
};

/** What to ask for: every chosen report, for every period each business has anything dated in. */
async function planRequests(params: {
  admin: ServerTarget;
  database: string;
  owners: string[];
  reports: ReportDefinition[];
  fromYear: number | null;
  toYear: number | null;
}): Promise<Plan> {
  const { admin, database, owners, reports, fromYear, toYear } = params;
  const ranges = await readActivityRanges(admin, database, owners);
  const names = await readEntityNames(admin, database);
  const plan: Plan = { owners: [], requests: [] };
  for (const ownerId of owners) {
    const range = ranges.get(ownerId);
    if (!range) {
      log(`${ownerId} has no ledger records or documents: skipped`);
      continue;
    }
    plan.owners.push({ id: ownerId, name: names.get(ownerId) ?? ownerId });
    const { years, months } = periodsBetween(range.first, range.last, { fromYear, toYear });
    for (const definition of reports) {
      if (definition.frequency === 'monthly') {
        for (const { year, month } of months) {
          plan.requests.push({ definition, period: { ownerId, year, month } });
        }
      } else {
        for (const year of years) {
          plan.requests.push({ definition, period: { ownerId, year, month: 1 } });
        }
      }
    }
  }
  return plan;
}

async function runSide(params: {
  label: 'base' | 'head';
  ref: string;
  source: string;
  admin: ServerTarget;
  root: string;
  outDir: string;
  keepClones: boolean;
  /** Given the clone, once it is migrated: what to ask this side for. */
  plan: (clone: string) => Promise<Plan>;
}): Promise<SideMeta & { plan: Plan }> {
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
    await migrateAndBuild({
      checkout,
      env: postgresEnv(admin, clone),
      logFile,
      log: message => log(`${label}: ${message}`),
    });

    const plan = await params.plan(clone);
    if (!plan.requests.length) {
      throw new Error('Nothing to replay: no business has activity in the chosen years.');
    }
    await prepareReadOnlyClone(
      admin,
      clone,
      plan.owners.map(owner => owner.id),
    );

    await assertPortFree();
    const server = new ReplayServer(checkout.dir, clone, readOnlyRoleTarget(admin), logFile);
    log(`${label}: starting the server`);
    await server.start();
    let lastShown = 0;
    try {
      const outcomes = await snapshotSide({
        server,
        requests: plan.requests,
        onProgress: (done, total) => {
          if (done === total || Date.now() - lastShown > 15_000) {
            lastShown = Date.now();
            log(`${label}: ${done} of ${total} reports`);
          }
        },
      });
      await writeFile(path.join(outDir, `${label}.json`), JSON.stringify(outcomes));
      return {
        ref,
        commit: checkout.commit,
        restarts: server.restarts,
        seconds: (Date.now() - started) / 1000,
        plan,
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

async function compareAndReport(outDir: string, options: { maxLines: number }) {
  const read = async <T>(name: string) =>
    JSON.parse(await readFile(path.join(outDir, name), 'utf8')) as T;
  const meta = await read<Meta>('meta.json');
  const base = await read<ReportOutcome[]>('base.json');
  const head = await read<ReportOutcome[]>('head.json');

  const comparisons = compareSides(
    base,
    head,
    Object.fromEntries(REPORTS.map(report => [report.key, compareOptions(report)])),
  );
  const titles = REPORTS.filter(report => meta.reports.includes(report.key));
  const summary = summarizeComparisons(comparisons);
  await writeFile(
    path.join(outDir, 'diff.json'),
    JSON.stringify({ meta, summary, reports: comparisons }, null, 1),
  );
  await writeFile(path.join(outDir, 'summary.json'), JSON.stringify({ meta, summary }, null, 2));
  await writeFile(
    path.join(outDir, 'report.html'),
    renderHtml(meta, titles, comparisons, { maxLines: 2000 }),
  );
  const text = renderText(meta, titles, comparisons, options);
  await writeFile(path.join(outDir, 'report.txt'), `${text}\n`);
  process.stdout.write(`${text}\n`);
  log(`Report: ${path.join(outDir, 'report.html')}; data: ${path.join(outDir, 'diff.json')}`);
  return summary;
}

function parseYear(value: string | undefined, option: string): number | null {
  if (value === undefined) {
    return null;
  }
  const year = Number(value);
  if (!Number.isInteger(year) || year < 1900 || year > 2200) {
    throw new Error(`${option} takes a year, such as 2024; got "${value}".`);
  }
  return year;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      source: { type: 'string' },
      base: { type: 'string', default: 'origin/main' },
      head: { type: 'string', default: 'HEAD' },
      owners: { type: 'string' },
      'from-year': { type: 'string' },
      'to-year': { type: 'string' },
      reports: { type: 'string' },
      out: { type: 'string' },
      'max-lines': { type: 'string', default: '20' },
      'fail-on-diff': { type: 'boolean', default: false },
      'keep-clones': { type: 'boolean', default: false },
    },
  });
  const reportOptions = { maxLines: Number(values['max-lines']) };
  const finish = (different: number) => {
    if (different && values['fail-on-diff']) {
      process.exitCode = 1;
    }
  };

  if (positionals[0] === 'compare') {
    const dir = positionals[1];
    if (!dir) {
      throw new Error('Usage: yarn taxes:replay compare <output dir>');
    }
    finish((await compareAndReport(dir, reportOptions)).different);
    return;
  }

  const source = values.source;
  if (!source) {
    throw new Error('Name the local database to replay: --source <name>.');
  }
  const reports = selectReports(values.reports);
  const fromYear = parseYear(values['from-year'], '--from-year');
  const toYear = parseYear(values['to-year'], '--to-year');
  const admin: ServerTarget = {
    host: process.env.REPLAY_POSTGRES_HOST || 'localhost',
    port: Number(process.env.REPLAY_POSTGRES_PORT || 5432),
    user: process.env.REPLAY_POSTGRES_USER || 'postgres',
    password: process.env.REPLAY_POSTGRES_PASSWORD || 'postgres',
  };
  if (!(await databaseExists(admin, source))) {
    throw new Error(`There is no database "${source}" on ${admin.host}:${admin.port}.`);
  }

  const setupLog = path.join(os.tmpdir(), 'taxes-replay-setup.log');
  const root = await repoRoot(setupLog);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outDir = path.resolve(values.out ?? path.join(OUT_ROOT, stamp));
  assertOutsideRepo(outDir, root);
  assertOutsideRepo(DEFAULT_ROOT, root);
  await mkdir(outDir, { recursive: true });
  const onlyOwners = values.owners ? values.owners.split(',').map(id => id.trim()) : null;

  const common = { source, admin, root, outDir, keepClones: values['keep-clones']! };
  const base = await runSide({
    ...common,
    label: 'base',
    ref: values.base!,
    plan: async clone => {
      const owners = await listOwners(admin, clone, onlyOwners);
      if (!owners.length) {
        throw new Error('No owners to replay: the source has no admin context for them.');
      }
      const plan = await planRequests({
        admin,
        database: clone,
        owners,
        reports,
        fromYear,
        toYear,
      });
      log(`base: ${plan.requests.length} reports of ${plan.owners.length} businesses`);
      return plan;
    },
  });
  // The head is asked for exactly what the base was asked for.
  const head = await runSide({
    ...common,
    label: 'head',
    ref: values.head!,
    plan: async () => base.plan,
  });

  const side = ({ ref, commit, restarts, seconds }: SideMeta): SideMeta => ({
    ref,
    commit,
    restarts,
    seconds,
  });
  const meta: Meta = {
    source,
    generatedAt: new Date().toISOString(),
    owners: base.plan.owners,
    reports: reports.map(report => report.key),
    fromYear,
    toYear,
    base: side(base),
    head: side(head),
  };
  await writeFile(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 2));
  finish((await compareAndReport(outDir, reportOptions)).different);
}

main().catch(error => {
  log((error as Error).message);
  process.exitCode ||= 2;
});
