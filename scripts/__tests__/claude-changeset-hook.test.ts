import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * `.claude/hooks/require-changeset-for-pr.mjs` denies opening a pull request whose branch changes
 * `packages/` without a changeset, the rule `.github/workflows/require-changeset.yml` enforces.
 * Each test runs the hook in a throwaway git repository with a local `origin`.
 */

const repoRoot = join(import.meta.dirname, '../..');
const HOOK = join(repoRoot, '.claude/hooks/require-changeset-for-pr.mjs');

type Settings = {
  hooks: Record<
    string,
    Array<{ matcher?: string; hooks: Array<{ type: string; command?: string }> }>
  >;
};

let work: string;
let clone: string;

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function commit(files: Record<string, string>, message = 'change') {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(clone, path)), { recursive: true });
    writeFileSync(join(clone, path), content);
  }
  git(clone, 'add', '-A');
  git(clone, 'commit', '-q', '-m', message);
}

function decision(toolName: string, toolInput: Record<string, unknown>) {
  const result = spawnSync(process.execPath, [HOOK], {
    cwd: clone,
    input: JSON.stringify({ tool_name: toolName, tool_input: toolInput }),
    encoding: 'utf8',
  });
  expect(result.status).toBe(0);
  if (result.stdout === '') return undefined;
  return JSON.parse(result.stdout).hookSpecificOutput.permissionDecision as string;
}

const bash = (command: string) => decision('Bash', { command });

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'changeset-hook-'));
  const origin = join(work, 'origin.git');
  clone = join(work, 'clone');
  git(work, 'init', '-q', '--bare', '-b', 'main', origin);
  git(work, 'clone', '-q', origin, clone);
  git(clone, 'config', 'user.email', 'test@example.com');
  git(clone, 'config', 'user.name', 'test');
  git(clone, 'config', 'commit.gpgsign', 'false');
  git(clone, 'checkout', '-q', '-b', 'main');
  commit({ 'packages/a/index.ts': 'export {};\n', '.changeset/README.md': 'readme\n' }, 'init');
  git(clone, 'push', '-q', 'origin', 'main');
  // The hook skips a PR for another repository than origin's, so give origin a GitHub-like URL
  // through a rewrite rule, keeping it local.
  git(clone, 'config', `url.${origin}.insteadOf`, 'https://github.com/urigo/accounter-fullstack');
  git(clone, 'remote', 'set-url', 'origin', 'https://github.com/urigo/accounter-fullstack');
  git(clone, 'checkout', '-q', '-b', 'feature');
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

describe('require-changeset-for-pr hook', () => {
  it('is wired for shell tools and MCP create_pull_request tools', () => {
    const settings = JSON.parse(
      readFileSync(join(repoRoot, '.claude/settings.json'), 'utf8'),
    ) as Settings;
    const entries = settings.hooks.PreToolUse.filter(entry =>
      entry.hooks.some(hook => hook.command?.includes('require-changeset-for-pr.mjs')),
    );
    const matchers = entries.map(entry => new RegExp(`^(?:${entry.matcher})$`));
    for (const tool of ['Bash', 'mcp__github__create_pull_request']) {
      expect(
        matchers.some(m => m.test(tool)),
        tool,
      ).toBe(true);
    }
  });

  it('denies opening a PR that changes packages/ without a changeset', () => {
    commit({ 'packages/a/index.ts': 'export const a = 1;\n' });
    expect(bash('gh pr create --title t --body b')).toBe('deny');
    expect(bash('git push -u origin feature && gh pr create --base main --title "x; y"')).toBe(
      'deny',
    );
    expect(
      bash(
        'gh api repos/urigo/accounter-fullstack/pulls -f title=t -f head=feature -f base=main -f body="b"',
      ),
    ).toBe('deny');
    expect(
      bash('gh api -X POST /repos/{owner}/{repo}/pulls --input body.json'),
    ).toBe('deny');
    expect(
      decision('mcp__github__create_pull_request', {
        owner: 'Urigo',
        repo: 'accounter-fullstack',
        base: 'main',
        head: 'feature',
      }),
    ).toBe('deny');
  });

  it('allows a PR whose branch adds a changeset, empty or not', () => {
    commit({
      'packages/a/index.ts': 'export const a = 1;\n',
      '.changeset/some-change.md': '---\n---\n\nTooling only.\n',
    });
    expect(bash('gh pr create --title t')).toBeUndefined();
    expect(bash('gh api repos/urigo/accounter-fullstack/pulls -f head=feature -f base=main')).toBe(
      undefined,
    );
  });

  it("does not count the bot's dependency changesets or the README", () => {
    commit({
      'packages/a/index.ts': 'export const a = 1;\n',
      '.changeset/@accounter_a-1-dependencies.md': '---\n---\n',
      '.changeset/README.md': 'changed\n',
    });
    expect(bash('gh pr create')).toBe('deny');
  });

  it('allows a PR that touches nothing under packages/', () => {
    commit({ 'docs/x.md': 'doc\n' });
    expect(bash('gh pr create')).toBeUndefined();
  });

  it('leaves other commands and other gh api calls alone', () => {
    commit({ 'packages/a/index.ts': 'export const a = 1;\n' });
    expect(bash('gh pr view 1')).toBeUndefined();
    expect(bash('gh api repos/urigo/accounter-fullstack/pulls')).toBeUndefined();
    expect(bash('gh api repos/urigo/accounter-fullstack/pulls/5/comments -f body=x')).toBe(
      undefined,
    );
    expect(bash('echo "gh pr create"')).toBeUndefined();
    expect(bash('gh pr create --repo someone/else')).toBeUndefined();
  });

  it('stays silent and exits 0 on input it does not understand', () => {
    const result = spawnSync(process.execPath, [HOOK], { cwd: clone, input: 'not json' });
    expect(result.status).toBe(0);
    expect(result.stdout.toString()).toBe('');
  });
});
