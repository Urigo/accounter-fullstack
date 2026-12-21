import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  baseCandidates,
  describeVitest,
  failureExcerpt,
  formatDuration,
  formatStepLine,
  lintableFiles,
  parseCheckArgs,
  parseVitestSummary,
  splitNul,
  stripAnsi,
  withoutFrozenPackages,
} from '../check/options.js';

/**
 * `yarn check:client` and `yarn check:server` are read by agents that act on one line per step.
 * These pin the arguments, the file filters and the way a failing step is cut down to a short read.
 */

describe('parseCheckArgs', () => {
  it('runs the whole client suite against origin/main by default', () => {
    expect(parseCheckArgs(['client'])).toEqual({
      target: 'client',
      keepGoing: false,
      build: false,
      noTests: false,
      related: false,
      base: 'origin/main',
      help: false,
    });
  });

  it('turns related mode on for --related, and for --changed with its base', () => {
    expect(parseCheckArgs(['client', '--related']).related).toBe(true);
    const changed = parseCheckArgs(['client', '--changed', 'origin/release']);
    expect(changed.related).toBe(true);
    expect(changed.base).toBe('origin/release');
  });

  it('keeps the base for ESLint and Prettier without limiting the tests', () => {
    const options = parseCheckArgs(['client', '--base', 'abc123']);
    expect(options.related).toBe(false);
    expect(options.base).toBe('abc123');
  });

  it('reads --keep-going and --build', () => {
    const options = parseCheckArgs(['client', '--keep-going', '--build']);
    expect(options.keepGoing).toBe(true);
    expect(options.build).toBe(true);
  });

  it('reads --no-tests', () => {
    expect(parseCheckArgs(['server', '--no-tests']).noTests).toBe(true);
    expect(parseCheckArgs(['client']).noTests).toBe(false);
  });

  it('runs only related tests on the server unless --full', () => {
    expect(parseCheckArgs(['server']).related).toBe(true);
    expect(parseCheckArgs(['server', '--full']).related).toBe(false);
  });

  it('refuses options that belong to the other target, and contradictions', () => {
    expect(() => parseCheckArgs(['server', '--build'])).toThrow(/client option/);
    expect(() => parseCheckArgs(['client', '--full'])).toThrow(/server option/);
    expect(() => parseCheckArgs(['server', '--full', '--related'])).toThrow(/contradict/);
    expect(() => parseCheckArgs(['client', '--changed', 'a', '--base', 'b'])).toThrow(
      /different bases/,
    );
    expect(() => parseCheckArgs(['client', '--changed', '--related'])).toThrow();
    expect(() => parseCheckArgs(['database'])).toThrow(/target/);
    expect(() => parseCheckArgs([])).toThrow(/target/);
  });
});

describe('baseCandidates', () => {
  it('falls back to main only for the default base', () => {
    expect(baseCandidates('origin/main')).toEqual(['origin/main', 'main']);
    expect(baseCandidates('origin/mian')).toEqual(['origin/mian']);
    expect(baseCandidates('some-branch')).toEqual(['some-branch']);
  });
});

describe('file filters', () => {
  it('lints what ESLint has a config for and leaves the rest to Prettier', () => {
    expect(
      lintableFiles([
        'a.ts',
        'b.tsx',
        'c.mjs',
        'd.cjs',
        'e.js',
        'f.graphql',
        'README.md',
        'package.json',
        'logo.svg',
        'g.d.ts.map',
      ]),
    ).toEqual(['a.ts', 'b.tsx', 'c.mjs', 'd.cjs', 'e.js', 'f.graphql']);
  });

  it('drops the frozen packages', () => {
    expect(
      withoutFrozenPackages([
        'packages/client/src/a.ts',
        'packages/old-accounter/src/a.ts',
        'packages/payper-mesh/x.ts',
        'packages/old-accounter-tools/x.ts',
      ]),
    ).toEqual(['packages/client/src/a.ts', 'packages/old-accounter-tools/x.ts']);
  });

  it('splits git -z output, keeping spaces in names', () => {
    expect(splitNul('a b.ts\0c.ts\0')).toEqual(['a b.ts', 'c.ts']);
    expect(splitNul('')).toEqual([]);
  });
});

const VITEST_FAILURE = `
 ✓ packages/client/src/ok.test.ts (3 tests) 4ms
 ❯ packages/client/src/bad.test.ts (2 tests | 1 failed) 9ms
   × adds > carries the one 2ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  packages/client/src/bad.test.ts > adds > carries the one
AssertionError: expected 3 to be 4 // Object.is equality

- Expected
+ Received

- 4
+ 3

 ❯ packages/client/src/bad.test.ts:7:19
      5|   it('carries the one', () => {
      6|     expect(add(1, 2)).toBe(4);
 ❯ node_modules/@vitest/runner/dist/chunk.js:1:1

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯

 Test Files  1 failed | 1 passed (2)
      Tests  1 failed | 4 passed | 2 skipped (7)
   Start at  10:00:00
   Duration  1.00s
`;

describe('parseVitestSummary', () => {
  it('reads the file and test totals, ANSI colour included', () => {
    const colored = VITEST_FAILURE.replace('Test Files', '\u001B[2m Test Files\u001B[22m');
    expect(parseVitestSummary(colored)).toEqual({
      files: { total: 2, passed: 1, failed: 1, skipped: 0 },
      tests: { total: 7, passed: 4, failed: 1, skipped: 2 },
    });
  });

  it('is null when no tests ran', () => {
    expect(parseVitestSummary('No test files found, exiting with code 0')).toBeNull();
  });

  it('describes a pass by its counts and a failure by what failed', () => {
    expect(
      describeVitest({
        files: { total: 412, passed: 412, failed: 0, skipped: 0 },
        tests: { total: 5120, passed: 5118, failed: 0, skipped: 2 },
      }),
    ).toBe('412 files, 5120 tests (2 skipped)');
    expect(describeVitest(parseVitestSummary(VITEST_FAILURE))).toBe(
      '1/2 files failed, 1/7 tests failed',
    );
    expect(describeVitest(null)).toBe('no related tests');
  });
});

describe('failureExcerpt on real vitest 5 output', () => {
  // A run with a suite that fails to import, two failing assertions and an unhandled rejection,
  // captured from `vitest run --project client`.
  const output = readFileSync(join(import.meta.dirname, 'fixtures/vitest-5-failures.txt'), 'utf8');
  const excerpt = failureExcerpt('vitest', output);
  const text = excerpt.join('\n');

  it('shows every failure, not only the first, within the line budget', () => {
    expect(excerpt.length).toBeLessThanOrEqual(30);
    expect(text).toContain('zz-a-import.test.ts [');
    expect(text).toContain('Failed to resolve import "./does-not-exist.js"');
    expect(text).toContain('zz-b-assert.test.ts > adds > carries the one');
    expect(text).toContain('zz-b-assert.test.ts > adds > is not four');
    expect(text).toContain('Unhandled Rejection');
    expect(text).toContain('Error: unhandled boom');
  });

  it('keeps the assertion diffs and where each test failed', () => {
    expect(text).toContain('AssertionError: expected 3 to be 4');
    expect(text).toMatch(/^- 4$/m);
    expect(text).toMatch(/^\+ 3$/m);
    expect(text).toContain('zz-b-assert.test.ts:7:19');
  });

  it('keeps the unhandled-error count and drops stack frames and boilerplate', () => {
    expect(text).toContain('Errors  1 error');
    expect(text).toContain('Test Files  2 failed | 1 passed (3)');
    expect(text).not.toContain('node_modules');
    expect(text).not.toContain('This error originated');
    expect(text).not.toContain('Vitest caught');
  });

  it('says how many failures did not fit', () => {
    const many = Array.from(
      { length: 40 },
      (_, index) => ` FAIL  |client| a.test.ts > case ${index}\nError: boom ${index}\n`,
    ).join('\n');
    const cut = failureExcerpt('vitest', `${many}\n Test Files  1 failed (1)\n`);
    expect(cut.length).toBeLessThanOrEqual(30);
    expect(cut.join('\n')).toMatch(/and \d+ more failures in the log/);
  });
});

describe('failureExcerpt', () => {
  it('names the failing test and keeps its assertion diff, without stack frames from node_modules', () => {
    const excerpt = failureExcerpt('vitest', VITEST_FAILURE);
    expect(excerpt[0]).toBe('FAIL  packages/client/src/bad.test.ts > adds > carries the one');
    const text = excerpt.join('\n');
    expect(text).toContain('AssertionError: expected 3 to be 4');
    expect(text).toContain('+ 3');
    expect(text).not.toContain('node_modules');
    expect(text).toContain('Test Files  1 failed | 1 passed (2)');
    expect(excerpt.length).toBeLessThanOrEqual(30);
  });

  it('caps a run with many failures', () => {
    const many = Array.from(
      { length: 40 },
      (_, index) => ` FAIL  a.test.ts > case ${index}\nError: boom ${index}\n`,
    ).join('\n');
    const excerpt = failureExcerpt('vitest', many);
    expect(excerpt.length).toBeLessThanOrEqual(30);
    expect(excerpt.join('\n')).toMatch(/and \d+ more failures in the log/);
  });

  it('shows the tail when vitest crashed before any test ran', () => {
    const excerpt = failureExcerpt('vitest', 'a\nb\nError: Failed to resolve import "x"\n');
    expect(excerpt.at(-1)).toBe('Error: Failed to resolve import "x"');
  });

  it('keeps only the tsc errors, and says how many were left out', () => {
    const output = [
      '$ tsc',
      ...Array.from({ length: 50 }, (_, index) => `src/a.ts(${index},1): error TS2322: bad ${index}`),
      'Found 50 errors',
    ].join('\n');
    const excerpt = failureExcerpt('tsc', output);
    expect(excerpt).toHaveLength(30);
    expect(excerpt[0]).toBe('src/a.ts(0,1): error TS2322: bad 0');
    expect(excerpt.at(-1)).toBe('… 21 more lines in the log');
  });

  it('keeps the ESLint files that have an error, not the ones with only warnings', () => {
    const output = [
      '$ yarn eslint a.ts b.ts',
      '/repo/a.ts',
      '  1:1  warning  Unexpected console statement  no-console',
      '/repo/b.ts',
      '  4:2  error  Prefer !! over Boolean(…)  no-restricted-syntax',
      '  5:2  warning  Unexpected console statement  no-console',
      '',
      '✖ 3 problems (1 error, 2 warnings)',
    ].join('\n');
    expect(failureExcerpt('lint', output, 30, '/repo')).toEqual([
      'b.ts',
      '  4:2  error  Prefer !! over Boolean(…)  no-restricted-syntax',
      '✖ 3 problems (1 error, 2 warnings)',
    ]);
  });

  it('lists the Prettier files', () => {
    const output = '[warn] a.ts\n[warn] b.ts\n[warn] Code style issues found in 2 files.\n';
    expect(failureExcerpt('prettier', output)).toEqual([
      '[warn] a.ts',
      '[warn] b.ts',
      '[warn] Code style issues found in 2 files.',
    ]);
  });

  it('takes the last lines of anything else', () => {
    const output = Array.from({ length: 100 }, (_, index) => `line ${index}`).join('\n');
    const excerpt = failureExcerpt('generic', output, 5);
    expect(excerpt).toEqual(['line 95', 'line 96', 'line 97', 'line 98', 'line 99']);
  });
});

describe('formatting', () => {
  it('prints durations the way a person reads them', () => {
    expect(formatDuration(0)).toBe('0.0s');
    expect(formatDuration(1234)).toBe('1.2s');
    expect(formatDuration(94_000)).toBe('1m34s');
    expect(formatDuration(3_605_000)).toBe('60m05s');
    expect(formatDuration(119_600)).toBe('2m00s');
    expect(formatDuration(179_700)).toBe('3m00s');
  });

  it('prints one aligned line per step', () => {
    expect(
      formatStepLine({ status: 'PASS', id: 'vitest', durationMs: 94_000, detail: '317 files, 3287 tests' }),
    ).toBe('PASS  vitest           1m34s  317 files, 3287 tests');
    expect(formatStepLine({ status: 'FAIL', id: 'tsc', durationMs: 41_000 })).toBe(
      'FAIL  tsc              41.0s',
    );
  });

  it('strips ANSI escapes', () => {
    expect(stripAnsi('\u001B[31mred\u001B[39m \u001B[2Kdone')).toBe('red done');
  });
});
