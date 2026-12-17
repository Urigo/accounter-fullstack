/**
 * Pure helpers for `scripts/restack-list.ts`: put the PRs of a stack in order and find what is
 * wrong with them. No I/O, so `scripts/__tests__/restack-order.test.ts` can cover them.
 */

export type StackPr = {
  number: number;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  base: string;
  head: string;
  headSha: string;
  /** Null when not fetched: only open PRs get a count. */
  commits: number | null;
  mergeable: string;
  mergedAt: string | null;
  url: string;
};

/**
 * Orders a stack bottom first. A PR's parent is the PR whose head branch is its base; PRs whose
 * base is not a head of the stack (`main`, usually) are the roots. Roots and siblings go by merge
 * time (merged PRs first), then by PR number, so merged steps come before the open ones even when
 * GitHub has already retargeted the lowest open PR to `main`.
 */
export function orderStack(prs: StackPr[]): StackPr[] {
  const byHead = new Map(prs.map(pr => [pr.head, pr]));
  const children = new Map<string, StackPr[]>();
  const roots: StackPr[] = [];
  for (const pr of prs) {
    if (byHead.has(pr.base) && pr.base !== pr.head) {
      const siblings = children.get(pr.base) ?? [];
      siblings.push(pr);
      children.set(pr.base, siblings);
    } else {
      roots.push(pr);
    }
  }

  const compare = (a: StackPr, b: StackPr) => {
    if (a.mergedAt && b.mergedAt) return a.mergedAt.localeCompare(b.mergedAt);
    if (a.mergedAt) return -1;
    if (b.mergedAt) return 1;
    return a.number - b.number;
  };

  const ordered: StackPr[] = [];
  const seen = new Set<number>();
  const visit = (pr: StackPr) => {
    if (seen.has(pr.number)) return;
    seen.add(pr.number);
    ordered.push(pr);
    for (const child of (children.get(pr.head) ?? []).sort(compare)) visit(child);
  };
  for (const root of roots.sort(compare)) visit(root);
  // A cycle of bases would leave PRs unreachable from any root; still show them.
  for (const pr of [...prs].sort(compare)) visit(pr);
  return ordered;
}

export type CheckOptions = {
  /** The branch the lowest open PR must target. */
  mainBranch: string;
  /** Flag an open PR whose commit count differs. Omit to skip the check. */
  expectCommits?: number;
};

/**
 * What is wrong with the open PRs of an ordered stack: a base that is not the previous open
 * step's head (or `main` for the lowest), an unexpected commit count, or a PR that is not
 * mergeable. `UNKNOWN` is reported separately: GitHub computes it lazily after a push.
 */
export function problemsIn(ordered: StackPr[], options: CheckOptions): Map<number, string[]> {
  const problems = new Map<number, string[]>();
  const add = (pr: StackPr, text: string) =>
    problems.set(pr.number, [...(problems.get(pr.number) ?? []), text]);

  let previous: StackPr | undefined;
  for (const pr of ordered.filter(item => item.state === 'OPEN')) {
    const wantedBase = previous ? previous.head : options.mainBranch;
    if (pr.base !== wantedBase) add(pr, `base is ${pr.base}, expected ${wantedBase}`);
    if (
      options.expectCommits !== undefined &&
      pr.commits !== null &&
      pr.commits !== options.expectCommits
    ) {
      add(pr, `${pr.commits} commits, expected ${options.expectCommits}`);
    }
    if (pr.mergeable === 'CONFLICTING') add(pr, 'conflicts');
    else if (pr.mergeable === 'UNKNOWN') add(pr, 'mergeable UNKNOWN: recheck in a few seconds');
    previous = pr;
  }
  return problems;
}
