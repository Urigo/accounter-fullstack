/**
 * Writes `scripts/vitest-durations.json`, the per-file durations `vitest-duration-sequencer.ts`
 * splits the CI shards by, from files `vitest-durations-reporter.ts` wrote.
 *
 * Usage: `yarn test:durations <file or folder>...`. A folder is searched for `*.json` files. The
 * usual source is a CI run's shards, whose files are uploaded as `vitest-durations-<shard>`:
 *
 *   gh run download <run id> -p 'vitest-durations-*' -D /tmp/vitest-durations
 *   yarn test:durations /tmp/vitest-durations
 *
 * Every file the inputs list gets their duration. One they don't list keeps the duration it had,
 * and one whose test file is gone is dropped.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DURATIONS_FILE, type DurationsFile } from './vitest-duration-sequencer.js';

const root = resolve(import.meta.dirname, '..');

function findJsonFiles(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).flatMap(entry => {
    const child = join(path, entry);
    return statSync(child).isDirectory()
      ? findJsonFiles(child)
      : entry.endsWith('.json')
        ? [child]
        : [];
  });
}

const inputs = process.argv.slice(2).flatMap(arg => findJsonFiles(resolve(arg)));
if (inputs.length === 0) {
  console.error('Usage: yarn test:durations <file or folder>... (see the header of this script)');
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
const fresh = new Set<string>();
for (const input of inputs) {
  const { durations = {} } = JSON.parse(readFileSync(input, 'utf8')) as Partial<DurationsFile>;
  for (const [key, ms] of Object.entries(durations)) {
    if (typeof ms !== 'number') continue;
    merged.set(key, Math.round(ms));
    fresh.add(key);
  }
}

for (const key of merged.keys()) {
  if (!existsSync(join(root, key.slice(key.indexOf(':') + 1)))) merged.delete(key);
}

const durations = Object.fromEntries([...merged].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const out: DurationsFile = { durations };
writeFileSync(join(root, DURATIONS_FILE), `${JSON.stringify(out, null, 2)}\n`);
console.log(
  `Wrote ${merged.size} durations to ${DURATIONS_FILE}: ${fresh.size} from ${inputs.length} input files.`,
);
