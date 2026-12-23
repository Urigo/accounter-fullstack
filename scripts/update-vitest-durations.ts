/**
 * Writes `scripts/vitest-durations.json` from the durations vitest recorded on this machine, for
 * `vitest-duration-sequencer.ts` to split the CI shards with.
 *
 * vitest keeps each file's last duration in `results.json` under its cache folder
 * (`node_modules/.vite/vitest/<hash>/`). Run the projects CI shards first, then this:
 *
 *   yarn vitest run --project unit --project client --project integration
 *   yarn test:durations
 *
 * Only the relative weights matter, so a local run is good enough. A file this run did not record
 * keeps the duration it already had; one whose test file is gone is dropped.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DURATIONS_FILE, type DurationsFile } from './vitest-duration-sequencer.js';

const root = resolve(import.meta.dirname, '..');
const cacheRoot = join(root, 'node_modules/.vite/vitest');

function findResultFiles(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  return entries.flatMap(entry => {
    const path = join(dir, entry);
    if (entry === 'results.json') return [path];
    return statSync(path).isDirectory() ? findResultFiles(path) : [];
  });
}

interface ResultsJson {
  projects?: Record<string, { files?: Record<string, { duration?: number }> }>;
}

const resultFiles = findResultFiles(cacheRoot).sort(
  (a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs,
);
if (resultFiles.length === 0) {
  console.error(`No results.json under ${cacheRoot}: run the test projects first.`);
  process.exit(1);
}

let existing: Record<string, number> = {};
try {
  existing = (JSON.parse(readFileSync(join(root, DURATIONS_FILE), 'utf8')) as DurationsFile)
    .durations;
} catch {
  // first run
}

const merged = new Map(Object.entries(existing));
let recorded = 0;
// Oldest first, so the latest run wins for a file several runs recorded.
for (const file of resultFiles) {
  const { projects = {} } = JSON.parse(readFileSync(file, 'utf8')) as ResultsJson;
  for (const [project, { files = {} }] of Object.entries(projects)) {
    for (const [path, { duration }] of Object.entries(files)) {
      if (typeof duration !== 'number' || project === 'demo-seed') continue;
      merged.set(`${project}:${path}`, Math.round(duration));
      recorded++;
    }
  }
}

for (const key of merged.keys()) {
  if (!existsSync(join(root, key.slice(key.indexOf(':') + 1)))) merged.delete(key);
}

const durations = Object.fromEntries([...merged].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const out: DurationsFile = { durations };
writeFileSync(join(root, DURATIONS_FILE), `${JSON.stringify(out, null, 2)}\n`);
console.log(`Wrote ${merged.size} durations (${recorded} from this run) to ${DURATIONS_FILE}.`);
