#!/usr/bin/env node
// PreToolUse hook that stops a Claude Code session from opening a pull request without a
// changeset (.claude/settings.json). It runs for every tool that runs a shell command (each hands
// over its command line as `tool_input.command`) and for GitHub MCP tools that create a pull
// request (`tool_input.base` / `tool_input.head`).
//
// It applies the same rule as .github/workflows/require-changeset.yml, before the PR exists
// instead of after CI fails on it: when the branch changes anything under `packages/`, it has to
// add or change a file matching `.changeset/*.md` whose name does not start with `@accounter`
// (those are the bot's dependency changesets). A change that releases nothing still needs one:
// an empty changeset (`yarn changeset --empty`, front matter `---\n---` and a line on what the PR
// does), as the repo's tooling and docs PRs have.
//
// A PR is opened by any of:
//   - `gh pr create [--base B] [--head H] [--repo O/R]`
//   - `gh api [-X POST] repos/O/R/pulls -f base=B -f head=H ...` (a cloud session's only way:
//     there, `gh pr` is refused); a body given with `--input file.json` is read for base/head
//   - an MCP tool whose name ends in `create_pull_request`
//
// The branch is compared with the base the way CI does (`git diff base...head`), on what is
// committed: the head is the local branch named by --head (or `origin/<head>`), else HEAD. The
// base is `origin/<base>`, fetched when it is missing; `main` when no base is named. A PR for
// another repository than this checkout's `origin` is left alone.
//
// It denies only when it is sure: any input it does not understand, and any git failure, leaves
// it silent, exit 0.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const DEFAULT_BASE = 'main';
const CHANGESET = /^\.changeset\/(?!@accounter)(?!README\.md$)[^/]*\.md$/;
const PULLS_ENDPOINT =
  /^(?:https:\/\/api\.github\.com\/)?\/?repos\/([^/\s]+)\/([^/\s]+)\/pulls\/?(?:\?.*)?$/;

function readPayload() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return undefined;
  }
}

/** Splits a command line into simple commands, each a list of words, honouring quotes. */
function simpleCommands(line) {
  const commands = [];
  let words = [];
  let word = '';
  let inWord = false;
  const endWord = () => {
    if (inWord) words.push(word);
    word = '';
    inWord = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'") {
      const end = line.indexOf("'", i + 1);
      word += line.slice(i + 1, end === -1 ? line.length : end);
      inWord = true;
      i = end === -1 ? line.length : end;
    } else if (c === '"') {
      i++;
      while (i < line.length && line[i] !== '"') {
        if (line[i] === '\\' && i + 1 < line.length) i++;
        word += line[i++];
      }
      inWord = true;
    } else if (c === '\\' && i + 1 < line.length) {
      if (line[i + 1] !== '\n') {
        word += line[i + 1];
        inWord = true;
      }
      i++;
    } else if (c === ';' || c === '&' || c === '|' || c === '\n' || c === '(' || c === ')') {
      endCommand();
    } else if (/\s/.test(c)) {
      endWord();
    } else {
      word += c;
      inWord = true;
    }
  }
  endCommand();
  return commands;
}

/** Value of `--name V`, `--name=V`, `-n V` or `-nV`, or undefined. */
function optionValue(words, long, short) {
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === long || (short && w === short)) return words[i + 1];
    if (w.startsWith(`${long}=`)) return w.slice(long.length + 1);
    if (short && w.startsWith(short) && w.length > short.length && !w.startsWith('--')) {
      return w.slice(short.length);
    }
  }
  return undefined;
}

/** The `key=value` fields of a `gh api` call (-f, -F, --field, --raw-field). */
function apiFields(words) {
  const fields = {};
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    let raw;
    if (['-f', '-F', '--field', '--raw-field'].includes(w)) raw = words[++i];
    else if (/^--(?:raw-)?field=/.test(w)) raw = w.slice(w.indexOf('=') + 1);
    else if (/^-[fF]./.test(w)) raw = w.slice(2);
    if (raw === undefined) continue;
    const eq = raw.indexOf('=');
    if (eq > 0) fields[raw.slice(0, eq)] = raw.slice(eq + 1);
  }
  return fields;
}

/** The PR one simple command would open, or undefined when it opens none. */
function prFromWords(words) {
  const gh = words.findIndex(w => w === 'gh' || w.endsWith('/gh'));
  if (gh === -1) return undefined;
  const args = words.slice(gh + 1);

  if (args[0] === 'pr' && args[1] === 'create') {
    return {
      repo: optionValue(args, '--repo', '-R'),
      base: optionValue(args, '--base', '-B'),
      head: optionValue(args, '--head', '-H'),
    };
  }

  if (args[0] === 'api') {
    const endpoint = args.map(w => PULLS_ENDPOINT.exec(w)).find(Boolean);
    if (!endpoint) return undefined;
    const fields = apiFields(args);
    const input = optionValue(args, '--input');
    const method = optionValue(args, '--method', '-X');
    const isPost = method
      ? method.toUpperCase() === 'POST'
      : Object.keys(fields).length > 0 || input !== undefined;
    if (!isPost) return undefined;
    let body = {};
    if (input && input !== '-') {
      try {
        body = JSON.parse(readFileSync(input, 'utf8'));
      } catch {
        body = {};
      }
    }
    const [, owner, repo] = endpoint;
    return {
      repo: owner === '{owner}' || repo === '{repo}' ? undefined : `${owner}/${repo}`,
      base: fields.base ?? body?.base,
      head: fields.head ?? body?.head,
    };
  }
  return undefined;
}

function git(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 20_000,
  }).trim();
}

function resolves(ref) {
  try {
    git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
    return true;
  } catch {
    return false;
  }
}

/** `owner/repo` of this checkout's origin, lower-cased, or undefined. */
function originRepo() {
  try {
    const url = git('config', '--get', 'remote.origin.url');
    const match = /[/:]([^/:]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url);
    return match ? `${match[1]}/${match[2]}`.toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}

function baseRef(base) {
  if (resolves(`origin/${base}`)) return `origin/${base}`;
  try {
    git('fetch', '--quiet', 'origin', base);
    if (resolves('FETCH_HEAD')) return git('rev-parse', 'FETCH_HEAD');
  } catch {
    // fall through
  }
  return resolves(base) ? base : undefined;
}

function headRef(head) {
  if (!head) return 'HEAD';
  // `owner:branch` is a branch of a fork; only the branch name is local.
  const branch = head.includes(':') ? head.slice(head.indexOf(':') + 1) : head;
  if (resolves(`refs/heads/${branch}`)) return `refs/heads/${branch}`;
  if (resolves(`origin/${branch}`)) return `origin/${branch}`;
  return undefined;
}

/** Why this PR may not be opened, or undefined when it may (or when unsure). */
function missingChangeset(pr) {
  if (pr.repo) {
    const origin = originRepo();
    if (origin && pr.repo.toLowerCase() !== origin) return undefined;
  }
  const baseName = pr.base || DEFAULT_BASE;
  const base = baseRef(baseName);
  const head = headRef(pr.head);
  if (!base || !head) return undefined;

  let changed;
  try {
    changed = git('diff', '--name-only', `${base}...${head}`).split('\n').filter(Boolean);
  } catch {
    return undefined;
  }
  if (!changed.some(file => file.startsWith('packages/'))) return undefined;
  if (changed.some(file => CHANGESET.test(file))) return undefined;

  return (
    `This pull request changes files under packages/ but its branch adds no changeset ` +
    `(compared ${head === 'HEAD' ? 'HEAD' : pr.head} with ${baseName}). ` +
    `.github/workflows/require-changeset.yml fails such a PR. Add a changeset first: ` +
    `a .changeset/<descriptive-name>.md with the affected packages and bump types in its front ` +
    `matter (e.g. "'@accounter/server': patch") and a line on the change, or an empty one ` +
    `(front matter "---\\n---") for a change that releases nothing. Commit it, push the branch, ` +
    `then open the pull request again.`
  );
}

const payload = readPayload();
const toolName = typeof payload?.tool_name === 'string' ? payload.tool_name : '';
const input = payload?.tool_input ?? {};

let prs = [];
if (/create_pull_request$/.test(toolName)) {
  prs = [
    {
      repo:
        typeof input.owner === 'string' && typeof input.repo === 'string'
          ? `${input.owner}/${input.repo}`
          : undefined,
      base: typeof input.base === 'string' ? input.base : undefined,
      head: typeof input.head === 'string' ? input.head : undefined,
    },
  ];
} else if (typeof input.command === 'string') {
  prs = simpleCommands(input.command).map(prFromWords).filter(Boolean);
}

for (const pr of prs) {
  const reason = missingChangeset(pr);
  if (reason) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: reason,
        },
      }),
    );
    break;
  }
}
