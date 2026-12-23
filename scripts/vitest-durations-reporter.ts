/**
 * Records how long each test file took, for `vitest-duration-sequencer.ts` to split the CI shards
 * by. Writes `{ "durations": { "<project>:<path>": ms } }` to the file `VITEST_DURATIONS_FILE`
 * names, and does nothing when it is unset.
 *
 * The time is the file's whole cost to its worker: setting up the environment and the harness,
 * the setup files, importing the test module (`collectDuration`, which includes everything it
 * imports and is most of the cost here), and the tests. vitest's own record (`results.json`) keeps
 * only the last of these, so a split by it weighs files by their smaller part.
 *
 * CI runs it on every pull request's shards and uploads the files (`vitest-durations-<shard>`).
 * To refresh the record from a run:
 *
 *   gh run download <run id> -p 'vitest-durations-*' -D /tmp/vitest-durations
 *   yarn test:durations /tmp/vitest-durations
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Reporter, TestModule } from 'vitest/node';
import { specificationKey, type DurationsFile } from './vitest-duration-sequencer.js';

export function moduleCost(diagnostic: ReturnType<TestModule['diagnostic']>): number {
  return Math.round(
    diagnostic.environmentSetupDuration +
      diagnostic.prepareDuration +
      diagnostic.setupDuration +
      diagnostic.collectDuration +
      diagnostic.duration,
  );
}

export default class DurationsReporter implements Reporter {
  onTestRunEnd(testModules: ReadonlyArray<TestModule>): void {
    const out = process.env.VITEST_DURATIONS_FILE;
    if (!out) return;
    const durations: Record<string, number> = {};
    for (const testModule of testModules) {
      const state = testModule.state();
      if (state !== 'passed' && state !== 'failed') continue;
      const key = specificationKey(
        testModule.project.config.root,
        testModule.project.name,
        testModule.moduleId,
      );
      durations[key] = moduleCost(testModule.diagnostic());
    }
    const file: DurationsFile = { durations };
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(file, null, 2)}\n`);
  }
}
