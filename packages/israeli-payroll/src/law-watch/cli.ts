/**
 * yarn workspace @accounter/israeli-payroll law-watch [--update] [--report file.md] [--json file.json]
 *   [--snapshot file] [--strict]
 *
 * The snapshot (default law-watch.snapshot.json) keeps the hashes of watched documents. A run adds
 * documents seen for the first time; --update also accepts changed ones, after a person checked them.
 *
 * Exit code 1 when a source changed (values missing, document changed, new publication); 2 with
 * --strict when a source could not be fetched; 0 otherwise. Paths are relative to the working
 * directory, which `yarn workspace … law-watch` sets to the package folder.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defaultWatchTargets } from './targets.js';
import { formatReport, runLawWatch, updatedSnapshot, type WatchSnapshot } from './watch.js';

async function main(args: string[]): Promise<number> {
  const flag = (name: string) => args.includes(name);
  const value = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const snapshotPath = resolve(value('--snapshot') ?? 'law-watch.snapshot.json');
  const snapshot: WatchSnapshot = existsSync(snapshotPath)
    ? JSON.parse(readFileSync(snapshotPath, 'utf8'))
    : {};

  const report = await runLawWatch({ targets: defaultWatchTargets(), snapshot });
  const markdown = formatReport(report);
  process.stdout.write(markdown);
  const reportPath = value('--report');
  if (reportPath) writeFileSync(reportPath, markdown);
  const jsonPath = value('--json');
  if (jsonPath) writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n');
  // --update acknowledges every change; otherwise only first-seen documents are recorded
  const acknowledge = flag('--update');
  writeFileSync(
    snapshotPath,
    JSON.stringify(updatedSnapshot(report, snapshot, { baselinesOnly: !acknowledge }), null, 2) +
      '\n',
  );
  if (acknowledge) {
    process.stdout.write(`\nAll changes acknowledged; snapshot written to ${snapshotPath}\n`);
    return 0;
  }
  if (report.changed) return 1;
  return flag('--strict') && report.errors ? 2 : 0;
}

main(process.argv.slice(2)).then(
  code => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(
      `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    process.exitCode = 3;
  },
);
