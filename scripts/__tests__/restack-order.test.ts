import { describe, expect, it } from 'vitest';
import { orderStack, problemsIn, type StackPr } from '../restack-order.js';

const pr = (number: number, head: string, base: string, extra: Partial<StackPr> = {}): StackPr => ({
  number,
  state: 'OPEN',
  base,
  head,
  headSha: `sha${number}`,
  commits: 1,
  mergeable: 'MERGEABLE',
  mergedAt: null,
  url: `https://example.test/pull/${number}`,
  ...extra,
});

describe('orderStack', () => {
  it('orders a chain bottom first whatever the input order', () => {
    const ordered = orderStack([pr(3, 'c', 'b'), pr(1, 'a', 'main'), pr(2, 'b', 'a')]);
    expect(ordered.map(item => item.number)).toEqual([1, 2, 3]);
  });

  it('puts merged steps before open ones, even when the lowest open PR already targets main', () => {
    const ordered = orderStack([
      pr(3, 'c', 'main'),
      pr(2, 'b', 'a', { state: 'MERGED', mergedAt: '2026-01-02T00:00:00Z' }),
      pr(1, 'a', 'main', { state: 'MERGED', mergedAt: '2026-01-01T00:00:00Z' }),
      pr(4, 'd', 'c'),
    ]);
    expect(ordered.map(item => item.number)).toEqual([1, 2, 3, 4]);
  });

  it('still lists PRs that form a cycle', () => {
    const ordered = orderStack([pr(1, 'a', 'b'), pr(2, 'b', 'a')]);
    expect(ordered.map(item => item.number).sort()).toEqual([1, 2]);
  });
});

describe('problemsIn', () => {
  const options = { mainBranch: 'main', expectCommits: 1 };

  it('reports nothing for a healthy stack', () => {
    const ordered = orderStack([pr(1, 'a', 'main'), pr(2, 'b', 'a')]);
    expect(problemsIn(ordered, options).size).toBe(0);
  });

  it('flags a lowest open PR still based on a merged step', () => {
    const ordered = orderStack([
      pr(1, 'a', 'main', { state: 'MERGED', mergedAt: '2026-01-01T00:00:00Z' }),
      pr(2, 'b', 'a'),
      pr(3, 'c', 'b'),
    ]);
    expect([...problemsIn(ordered, options)]).toEqual([[2, ['base is a, expected main']]]);
  });

  it('flags a step above the first that skips its predecessor', () => {
    const ordered = orderStack([pr(1, 'a', 'main'), pr(2, 'b', 'a'), pr(3, 'c', 'main')]);
    expect(problemsIn(ordered, options).get(3)).toEqual(['base is main, expected b']);
  });

  it('flags commit counts, conflicts and unknown mergeability', () => {
    const ordered = orderStack([
      pr(1, 'a', 'main', { commits: 3 }),
      pr(2, 'b', 'a', { mergeable: 'CONFLICTING' }),
      pr(3, 'c', 'b', { mergeable: 'UNKNOWN' }),
    ]);
    const problems = problemsIn(ordered, options);
    expect(problems.get(1)).toEqual(['3 commits, expected 1']);
    expect(problems.get(2)).toEqual(['conflicts']);
    expect(problems.get(3)).toEqual(['mergeable UNKNOWN: recheck in a few seconds']);
  });

  it('ignores PRs whose commits were not fetched', () => {
    const ordered = orderStack([pr(1, 'a', 'main', { commits: null })]);
    expect(problemsIn(ordered, options).size).toBe(0);
  });

  it('skips the commit count check when none is expected', () => {
    const ordered = orderStack([pr(1, 'a', 'main', { commits: 3 })]);
    expect(problemsIn(ordered, { mainBranch: 'main' }).size).toBe(0);
  });
});
