/**
 * `yarn restack:list <prefix>`: list a stack of PRs (one branch per step, each PR based on the
 * previous step's branch) bottom first, with each PR's state, base, head commit, commit count and
 * mergeability, and where each local branch stands. Read-only: it never writes to git or GitHub.
 * Used by the `restack` skill (`.claude/skills/restack/SKILL.md`).
 *
 *   yarn restack:list charge-discussions                 # branches named charge-discussions/...
 *   yarn restack:list charge-discussions --expect-commits 1
 *   yarn restack:list charge-discussions --wait          # retry while mergeability is UNKNOWN
 *   yarn restack:list charge-discussions --json
 *
 * Needs `gh` signed in. The PRs come from `gh pr list --state all --search "head:<prefix>/"`, and
 * are filtered again by branch name, because the search also matches branches that merely contain
 * the prefix.
 */
import { spawnSync } from 'node:child_process';
import { orderStack, problemsIn, type StackPr } from './restack-order.js';

type Args = {
  prefix: string;
  main: string;
  expectCommits?: number;
  wait: boolean;
  json: boolean;
};

const USAGE = `Usage: yarn restack:list <branch-prefix> [--main <branch>] [--expect-commits <n>] [--wait] [--json]`;

function parseArgs(argv: string[]): Args {
  const args: Args = { prefix: '', main: 'main', wait: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--wait') args.wait = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--main') args.main = argv[++i] ?? '';
    else if (arg === '--expect-commits') args.expectCommits = Number(argv[++i]);
    else if (arg.startsWith('-')) fail(`Unknown option ${arg}\n${USAGE}`);
    else if (args.prefix) fail(`Unexpected argument ${arg}\n${USAGE}`);
    else args.prefix = arg.replace(/\/+$/, '');
  }
  if (!args.prefix) fail(USAGE);
  if (!args.main) fail(`--main needs a branch name\n${USAGE}`);
  if (args.expectCommits !== undefined && !Number.isInteger(args.expectCommits)) {
    fail(`--expect-commits needs a number\n${USAGE}`);
  }
  return args;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function run(command: string, args: string[]): string {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) {
    fail(`${command} ${args.join(' ')} failed:\n${result.stderr || result.error}`);
  }
  return result.stdout.trim();
}

type GhPr = {
  number: number;
  state: StackPr['state'];
  baseRefName: string;
  headRefName: string;
  headRefOid: string;
  mergeable: string;
  mergedAt: string | null;
  url: string;
};

/**
 * The REST `commits` count. Not `gh pr list --json commits`: that asks GraphQL for every commit's
 * authors and is refused ("exceeds the maximum limit of 500,000 nodes") on a stack this size.
 */
function commitCount(number: number): number {
  return Number(run('gh', ['api', `repos/{owner}/{repo}/pulls/${number}`, '--jq', '.commits']));
}

/** The stack's PRs from one `gh pr list` call, without commit counts (a call per PR). */
function listStack(prefix: string): StackPr[] {
  const out = run('gh', [
    'pr',
    'list',
    '--state',
    'all',
    '--search',
    `head:${prefix}/`,
    '--limit',
    '200',
    '--json',
    'number,state,baseRefName,headRefName,headRefOid,mergeable,mergedAt,url',
  ]);
  return (JSON.parse(out) as GhPr[])
    .filter(pr => pr.headRefName.startsWith(`${prefix}/`))
    .map(pr => ({
      number: pr.number,
      state: pr.state,
      base: pr.baseRefName,
      head: pr.headRefName,
      headSha: pr.headRefOid,
      commits: null,
      mergeable: pr.mergeable,
      mergedAt: pr.mergedAt,
      url: pr.url,
    }));
}

/**
 * Commit counts for the open PRs only: a merged step's count is of no use and costs a call.
 * `--wait` does not refresh them (see `settle`), so a count read right after a push can be stale:
 * run the command again.
 */
function withCommitCounts(prs: StackPr[]): StackPr[] {
  return prs.map(pr => (pr.state === 'OPEN' ? { ...pr, commits: commitCount(pr.number) } : pr));
}

/** Local branch -> the worktree directory it is checked out in (the main checkout included). */
function checkedOutBranches(): Map<string, string> {
  const result = new Map<string, string>();
  let directory = '';
  for (const line of run('git', ['worktree', 'list', '--porcelain']).split('\n')) {
    if (line.startsWith('worktree ')) directory = line.slice('worktree '.length);
    else if (line.startsWith('branch refs/heads/')) {
      result.set(line.slice('branch refs/heads/'.length), directory);
    }
  }
  return result;
}

/** The local branch's commit, or null when there is no such local branch. */
function localSha(branch: string): string | null {
  const result = spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], {
    encoding: 'utf8',
  });
  return result.status === 0 ? result.stdout.trim() : null;
}

function sleep(seconds: number) {
  spawnSync('sleep', [String(seconds)]);
}

const args = parseArgs(process.argv.slice(2));

let prs = listStack(args.prefix);
if (prs.length === 0) fail(`No PRs found with head branches under ${args.prefix}/`);
prs = withCommitCounts(prs);

// GitHub computes mergeability lazily after a push: ask again while an open PR still says UNKNOWN.
// Only the one `gh pr list` call is repeated; the commit counts already read are kept.
for (let attempt = 0; args.wait && attempt < 6; attempt++) {
  if (!prs.some(pr => pr.state === 'OPEN' && pr.mergeable === 'UNKNOWN')) break;
  sleep(5);
  const counts = new Map(prs.map(pr => [pr.number, pr.commits]));
  prs = listStack(args.prefix).map(pr => ({ ...pr, commits: counts.get(pr.number) ?? null }));
}

const ordered = orderStack(prs);
const problems = problemsIn(ordered, { mainBranch: args.main, expectCommits: args.expectCommits });
const worktrees = checkedOutBranches();

const rows = ordered.map((pr, index) => {
  const local = localSha(pr.head);
  const notes = [...(problems.get(pr.number) ?? [])];
  const checkedOutIn = worktrees.get(pr.head) ?? null;
  if (pr.state === 'OPEN') {
    if (local === null) notes.push('no local branch');
    else if (local !== pr.headSha) notes.push('local branch differs from the PR head');
  }
  return {
    step: index + 1,
    pr: pr.number,
    state: pr.state,
    branch: pr.head,
    base: pr.base,
    sha: pr.headSha,
    commits: pr.commits,
    mergeable: pr.state === 'OPEN' ? pr.mergeable : '-',
    localSha: local,
    checkedOutIn,
    notes,
    url: pr.url,
  };
});

if (args.json) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  const short = (sha: string | null) => (sha ? sha.slice(0, 9) : '-');
  // Branch names without the shared prefix, and worktrees by folder name: the full paths are what
  // made a plain console.table unreadable.
  const strip = (name: string) => name.replace(`${args.prefix}/`, '');
  const table = [
    [
      'step',
      'PR',
      'state',
      'branch',
      'base',
      'head',
      'commits',
      'mergeable',
      'local',
      'checked out in',
    ],
    ...rows.map(row => [
      String(row.step),
      `#${row.pr}`,
      row.state,
      strip(row.branch),
      strip(row.base),
      short(row.sha),
      row.commits === null ? '-' : String(row.commits),
      row.mergeable,
      short(row.localSha),
      row.checkedOutIn ? row.checkedOutIn.split('/').at(-1)! : '-',
    ]),
  ];
  const widths = table[0]!.map((_, column) => Math.max(...table.map(line => line[column]!.length)));
  for (const line of table) {
    console.log(
      line
        .map((cell, column) => cell.padEnd(widths[column]!))
        .join('  ')
        .trimEnd(),
    );
  }
  console.log(`(branches shown without the ${args.prefix}/ prefix)`);
  const noted = rows.filter(row => row.notes.length > 0);
  for (const row of noted) console.log(`#${row.pr}: ${row.notes.join('; ')}`);
  if (noted.length === 0) console.log('No problems found.');

  const lastMerged = [...rows].reverse().find(row => row.state === 'MERGED');
  if (lastMerged) {
    console.log(
      `\nLast merged step: #${lastMerged.pr}, old tip ${lastMerged.sha} (the <old-base> for the steps above it).`,
    );
  }
}
