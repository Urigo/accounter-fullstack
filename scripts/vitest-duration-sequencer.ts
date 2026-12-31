/**
 * Splits test files between `--shard` runners by how long each file takes, not by their count.
 *
 * vitest's own `shard()` orders files by a hash of their path and gives each runner an equal
 * number of them, so one runner can get most of the slow files: on CI the four runners' test steps
 * took from 82 s to 163 s. This sequencer gives each file the duration recorded for it in
 * `vitest-durations.json` and fills the runners greedily, longest file first, so they finish at
 * about the same time.
 *
 * Every runner computes the whole split and keeps its own part, so all of them must see the same
 * input, or a file could be left out or run twice. The durations therefore come from a file
 * checked into the repository, never from a cache a runner restores on its own. A file with no
 * recorded duration (a new test) counts as the median of the ones that have one, so the split
 * stays complete and deterministic however old the record is. A stale record only makes the split
 * less even. Each CI shard records its files' durations (`vitest-durations-reporter.ts`, which
 * counts their import time too); `yarn test:durations` writes them into the record.
 */
import { readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

export const DURATIONS_FILE = 'scripts/vitest-durations.json';

export interface DurationsFile {
  /** Milliseconds per file, keyed by `<project>:<path from the repository root>`. */
  durations: Record<string, number>;
}

export interface WeightedItem<T> {
  key: string;
  weight: number;
  item: T;
}

/**
 * Splits the items into `count` parts of about equal total weight: heaviest first, each to the
 * part with the least weight so far (the lowest index on a tie). The result depends only on the
 * keys and weights, not on the order the items come in, and every item lands in exactly one part.
 */
export function partitionByWeight<T>(items: readonly WeightedItem<T>[], count: number): T[][] {
  const parts = Array.from({ length: count }, () => ({ total: 0, items: [] as T[] }));
  const ordered = [...items].sort((a, b) =>
    b.weight === a.weight ? (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : b.weight - a.weight,
  );
  for (const { weight, item } of ordered) {
    let lightest = parts[0]!;
    for (const part of parts) if (part.total < lightest.total) lightest = part;
    lightest.items.push(item);
    lightest.total += weight;
  }
  return parts.map(part => part.items);
}

/** The weight of each key: its recorded duration, or the median of the recorded ones it has. */
export function weighKeys(keys: readonly string[], durations: Record<string, number>): number[] {
  const known = keys
    .map(key => durations[key])
    .filter((value): value is number => typeof value === 'number' && value >= 0)
    .sort((a, b) => a - b);
  const median = known.length ? known[Math.floor(known.length / 2)]! : 1000;
  return keys.map(key => {
    const value = durations[key];
    return typeof value === 'number' && value >= 0 ? value : median;
  });
}

export function readDurations(root: string): Record<string, number> {
  try {
    const parsed = JSON.parse(readFileSync(resolve(root, DURATIONS_FILE), 'utf8')) as DurationsFile;
    return parsed.durations ?? {};
  } catch {
    // No record: every file weighs the same, which still splits them completely.
    return {};
  }
}

export function specificationKey(root: string, projectName: string, moduleId: string): string {
  return `${projectName}:${relative(root, moduleId).split(sep).join('/')}`;
}

export default class DurationSequencer extends BaseSequencer {
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { root, shard } = this.ctx.config;
    if (!shard) return files;
    const keys = files.map(spec => specificationKey(root, spec.project.name, spec.moduleId));
    const weights = weighKeys(keys, readDurations(root));
    const parts = partitionByWeight(
      files.map((spec, i) => ({ key: keys[i]!, weight: weights[i]!, item: spec })),
      shard.count,
    );
    return parts[shard.index - 1] ?? [];
  }
}
