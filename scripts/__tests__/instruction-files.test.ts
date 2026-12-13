import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Keeps the repo's agent instruction files honest: the `CLAUDE.md` hierarchy, `REVIEW.md`, and
 * the rules, agents, skills and commands under `.claude/` and in the plugins under `plugins/`.
 *
 * These files are read by every agent session as if they were true. Nothing else checks them,
 * so they rot: a renamed file or a removed script leaves an instruction pointing at nothing,
 * and the agent either wastes a turn looking for it or, worse, invents something to match.
 * They are also an injection surface: text an agent obeys, which a reviewer reads in a rendered
 * diff where invisible characters do not show. So, for every instruction file:
 *
 * 1. Every backticked repo path exists, every `@file` import exists, and every `yarn` script
 *    named in it is real. A path is resolved from the repo root, the file's own directory and its
 *    package root (and, for a rule, the directories its `paths:` frontmatter scopes it to). Paths
 *    git ignores are generated (`dist/`, `__generated__/`, `gql/`, `schema.graphql`) and are
 *    skipped, since a fresh checkout has none of them. Intentional exceptions go in `ALLOWLIST`,
 *    with a reason.
 * 2. It holds no bidi control, zero-width or Unicode tag character.
 * 3. A `CLAUDE.md` stays within `CLAUDE_MD_MAX_LINES`: longer files are followed less reliably.
 */

const repoRoot = join(import.meta.dirname, '../..');

/** Anthropic's guidance for a `CLAUDE.md`. Split a longer one into `.claude/rules/` or a package. */
const CLAUDE_MD_MAX_LINES = 200;

/** Excluded from the monorepo build and never edited; see "Frozen packages" in `CLAUDE.md`. */
const FROZEN_PACKAGES = ['old-accounter', 'hashavshevet-mesh', 'payper-mesh'];

type AllowlistEntry = {
  /** The instruction file, relative to the repo root. */
  file: string;
  /** The backticked text, exactly as written. */
  reference: string;
  /** Why it is not a stale reference. Required. */
  reason: string;
};

/**
 * References that look like repo paths but are not meant to resolve. Every entry must still
 * match a reference in its file, or "keeps no allowlist entry that matches nothing" fails: this
 * list cannot rot either. An entry for a file that does not exist on this branch is left alone.
 */
const ALLOWLIST: AllowlistEntry[] = [
  {
    file: '.claude/commands/new-module.md',
    reference: 'resolvers/index.ts',
    reason: 'A file the command creates, inside the new module it scaffolds.',
  },
  {
    file: 'packages/email-ingestion-gateway/CLAUDE.md',
    reference: 'graphql/mutations.ts',
    reason: 'A row of the "Module map (`src/`)" table, whose heading names the directory.',
  },
  {
    file: 'packages/israeli-payroll/CLAUDE.md',
    reference: 'src/rules/years/yNNNN.ts',
    reason: 'A pattern: one file per tax year, `NNNN` standing for the year.',
  },
];

/** Code points that render as nothing, or reorder what is around them. */
const INVISIBLE = [
  { from: 0x20_2a, to: 0x20_2e, kind: 'bidi control' },
  { from: 0x20_66, to: 0x20_69, kind: 'bidi isolate' },
  { from: 0x20_0b, to: 0x20_0d, kind: 'zero-width character' },
  { from: 0xfe_ff, to: 0xfe_ff, kind: 'zero-width no-break space (BOM)' },
  // "ASCII smuggling": an invisible copy of each ASCII character, read by models as text.
  { from: 0xe_00_00, to: 0xe_00_7f, kind: 'Unicode tag character' },
];

/** Yarn's own commands, which `yarn <name>` runs instead of a script. */
const YARN_COMMANDS = new Set(
  (
    'add bin cache config constraints dedupe dlx exec explain info init install link node npm ' +
    'pack patch patch-commit plugin rebuild remove run search set stage unlink unplug up ' +
    'upgrade-interactive version why workspace workspaces'
  ).split(' '),
);

const toPosix = (path: string) => path.split(sep).join('/');

/** Every file git tracks, plus new ones it does not ignore, relative to the repo root. */
function repoFiles(): string[] {
  const listed = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`);
  return [...new Set(listed.stdout.split('\n').filter(Boolean))];
}

/**
 * The instruction files, relative to the repo root. A plugin in `plugins/` holds skills, agents
 * and commands as `.claude/` does; a skill linked into `.claude/skills/` is checked at its source.
 */
function instructionFiles(files: string[]): { found: string[]; brokenSkillLinks: string[] } {
  const found = files
    .filter(path => !path.split('/').includes('node_modules'))
    .filter(path => !path.startsWith('.claude/worktrees/'))
    .filter(path => !FROZEN_PACKAGES.some(name => path.startsWith(`packages/${name}/`)))
    .filter(
      path =>
        path === 'CLAUDE.md' ||
        path.endsWith('/CLAUDE.md') ||
        path === 'REVIEW.md' ||
        /^(\.claude|plugins\/[^/]+)\/(rules|agents|commands)\/.+\.md$/.test(path) ||
        /^(\.claude|plugins\/[^/]+)\/skills\/[^/]+\/SKILL\.md$/.test(path),
    )
    .filter(path => existsSync(join(repoRoot, path)))
    .sort();

  // git lists a symlink as one entry, so a linked skill shows here as its bare directory name.
  const brokenSkillLinks = files
    .filter(path => /^\.claude\/skills\/[^/]+$/.test(path))
    .filter(path => !existsSync(join(repoRoot, path, 'SKILL.md')));

  return { found, brokenSkillLinks };
}

/** The nearest directory at or above `dir` that holds a `package.json`, within the repo. */
function packageRoot(dir: string): string {
  for (let current = dir; ; current = dirname(current)) {
    if (existsSync(join(current, 'package.json'))) return current;
    if (relative(repoRoot, current) === '' || dirname(current) === current) return repoRoot;
  }
}

/** The `paths:` globs of a rule's frontmatter. */
function frontmatterPaths(text: string): string[] {
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1];
  if (!frontmatter) return [];
  const block = /^paths:\s*\n((?:\s+-.*\n?)+)/m.exec(frontmatter)?.[1] ?? '';
  return block
    .split('\n')
    .map(line => line.replace(/^\s*-\s*/, '').replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

/** The directories a reference in `file` may be relative to. */
function bases(file: string, text: string): string[] {
  const own = dirname(join(repoRoot, file));
  const found = [repoRoot, own, packageRoot(own)];
  for (const glob of frontmatterPaths(text)) {
    const literal = glob.split('/');
    const firstGlob = literal.findIndex(segment => /[*?[{]/.test(segment));
    const dir = join(repoRoot, ...literal.slice(0, firstGlob === -1 ? undefined : firstGlob));
    if (existsSync(dir)) found.push(dir, packageRoot(dir));
  }
  return [...new Set(found)];
}

type Reference = { file: string; line: number; text: string };

/**
 * The inline code spans, the lines of fenced code blocks and the `@` imports, with their line
 * numbers. Frontmatter is left out: a rule's `paths:` are globs, and its own scope.
 */
function codeIn(
  file: string,
  text: string,
): { spans: Reference[]; shell: Reference[]; imports: Reference[] } {
  const lines = text.split('\n');
  const prose: string[] = [];
  const shell: Reference[] = [];

  let start = 0;
  if (lines[0] === '---') {
    const close = lines.indexOf('---', 1);
    if (close !== -1) start = close + 1;
  }

  let fence: string | null = null;
  for (const [index, line] of lines.entries()) {
    if (index < start) {
      prose.push('');
      continue;
    }
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence === null && marker) {
      fence = marker;
      prose.push('');
      continue;
    }
    if (fence !== null) {
      // Closed by a bare run of the same character, at least as long as the one that opened it.
      const closing = /^\s*(`{3,}|~{3,})\s*$/.exec(line)?.[1];
      if (closing && closing[0] === fence[0] && closing.length >= fence.length) {
        fence = null;
      } else {
        shell.push({ file, line: index + 1, text: line });
      }
      prose.push('');
      continue;
    }
    prose.push(line);
  }

  // Over the whole text rather than line by line: a code span may wrap.
  const joined = prose.join('\n');
  const lineAt = (index: number) => joined.slice(0, index).split('\n').length;
  const spans: Reference[] = [];
  const codeSpan = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g;
  for (const match of joined.matchAll(codeSpan)) {
    spans.push({ file, line: lineAt(match.index), text: match[2]!.replace(/\s+/g, ' ').trim() });
  }

  // `@path/to/file.md` outside code: Claude Code inlines that file, relative to this one.
  const imports: Reference[] = [];
  const outsideCode = joined.replace(codeSpan, match => match.replace(/[^\n]/g, ' '));
  for (const match of outsideCode.matchAll(/(?<=^|\s)@([\w./-]+\.[a-z]+)(?=\s|$)/gim)) {
    imports.push({ file, line: lineAt(match.index), text: match[1]! });
  }
  return { spans, shell, imports };
}

/**
 * The path a code span names, or null when it is not one: a URL or URL path, an npm package, a
 * glob, a placeholder (`<name>`, `$ARGUMENTS`), a command, or a bare directory name such as
 * `helpers/` or `__tests__/`, which names a convention (every module has one) rather than a place.
 */
function asPath(span: string, fileBases: string[]): string | null {
  const text = span.replace(/:\d+(?:-\d+)?$/, ''); // `file.ts:42`
  if (!text.includes('/') || !/^[\w.@/-]+$/.test(text)) return null;
  if (text.startsWith('/') || text.startsWith('@')) return null;

  const segments = text.replace(/\/$/, '').split('/');
  if (segments.length < 2 || segments.includes('')) return null;
  // `api.example.com/path`: a host, not a directory.
  if (/^[a-z\d-]+(\.[a-z\d-]+)+$/i.test(segments[0]!)) return null;

  const looksLikePath =
    text.endsWith('/') ||
    /\.[a-z][a-z\d]*$/i.test(segments.at(-1)!) ||
    fileBases.some(base => existsSync(join(base, segments[0]!)));
  return looksLikePath ? text : null;
}

/** Where a path may live: under each base, and as the `.ts` source of a `.js` import specifier. */
function candidates(path: string, fileBases: string[]): string[] {
  return fileBases.flatMap(base => {
    const absolute = join(base, path);
    if (/\.jsx?$/.test(path)) {
      const stem = absolute.replace(/\.jsx?$/, '');
      return [absolute, `${stem}.ts`, `${stem}.tsx`, `${stem}.mts`];
    }
    return [absolute];
  });
}

/** Which of these repo-relative paths git ignores. */
function gitIgnored(paths: string[]): Set<string> {
  if (paths.length === 0) return new Set();
  const result = spawnSync('git', ['check-ignore', '--stdin'], {
    cwd: repoRoot,
    input: paths.join('\n'),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  // Exit 1 means "none of them": not an error.
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`git check-ignore failed: ${result.stderr}`);
  }
  return new Set(result.stdout.split('\n').filter(Boolean));
}

type Workspace = { dir: string; scripts: Set<string> };

/** Every workspace by package name, plus the root under `''`. */
function workspaces(files: string[]): Map<string, Workspace> {
  const read = (dir: string) =>
    JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
      name?: string;
      scripts?: Record<string, string>;
    };
  const all = new Map<string, Workspace>();
  all.set('', { dir: repoRoot, scripts: new Set(Object.keys(read(repoRoot).scripts ?? {})) });

  for (const path of files) {
    const match = /^packages\/([^/]+)\/package\.json$/.exec(path);
    if (!match || FROZEN_PACKAGES.includes(match[1]!)) continue;
    const dir = join(repoRoot, 'packages', match[1]!);
    if (!existsSync(join(dir, 'package.json'))) continue;
    const manifest = read(dir);
    if (manifest.name) {
      all.set(manifest.name, { dir, scripts: new Set(Object.keys(manifest.scripts ?? {})) });
    }
  }
  return all;
}

type YarnCommand = Reference & { workspace: string | null; name: string };

/** A placeholder (`<package-name>`, `<script>`) or a flag: no script to look up. */
const namesNothing = (word: string | null | undefined) =>
  word == null || word === '' || /[<>${}]/.test(word) || word.startsWith('-');

/** The `yarn` invocations in a line of shell: `yarn <name>` and `yarn workspace <pkg> <name>`. */
function yarnCommands(reference: Reference): YarnCommand[] {
  const commands: YarnCommand[] = [];
  const shell = reference.text.replace(/^\s*\$\s+/, '').replace(/\s#.*$/, '');
  for (const part of shell.split(/&&|\|\||;|\|/)) {
    const words = part.trim().split(/\s+/);
    if (words[0] !== 'yarn' || words.length < 2) continue;

    let workspace: string | null = null;
    let rest = words.slice(1);
    if (rest[0] === 'workspace') {
      workspace = rest[1] ?? '';
      rest = rest.slice(2);
    } else if (rest[0] === 'run') {
      rest = rest.slice(1);
    }
    const name = rest[0];
    if (namesNothing(name) || (workspace !== null && namesNothing(workspace))) continue;

    commands.push({ ...reference, workspace, name: name! });
  }
  return commands;
}

/** Why a `yarn` invocation would fail, or null when it would run. */
function yarnProblem(
  command: YarnCommand,
  all: Map<string, Workspace>,
  ownPackage: string,
): string | null {
  const binExists = (dir: string) => existsSync(join(dir, 'node_modules/.bin', command.name));

  if (command.workspace !== null) {
    const target = all.get(command.workspace);
    if (!target) return `no workspace named ${command.workspace}`;
    if (YARN_COMMANDS.has(command.name) || target.scripts.has(command.name)) return null;
    if (binExists(target.dir) || binExists(repoRoot)) return null;
    return `${command.workspace} has no script named ${command.name}`;
  }

  // Run from the repo root or from the package whose `CLAUDE.md` names it: either may be meant.
  const root = all.get('')!;
  const own = [...all.values()].find(workspace => workspace.dir === ownPackage) ?? root;
  if (YARN_COMMANDS.has(command.name)) return null;
  if (root.scripts.has(command.name) || own.scripts.has(command.name)) return null;
  if (binExists(repoRoot) || binExists(own.dir)) return null;
  return `no script named ${command.name}`;
}

type Scan = {
  files: string[];
  imports: Reference[];
  paths: (Reference & { path: string })[];
  missingPaths: string[];
  yarn: YarnCommand[];
  badYarn: string[];
  allowlisted: Set<AllowlistEntry>;
};

function scan(): Scan {
  const listed = repoFiles();
  const { found: files, brokenSkillLinks } = instructionFiles(listed);
  const all = workspaces(listed);
  const allowlisted = new Set<AllowlistEntry>();
  const paths: Scan['paths'] = [];
  const yarn: YarnCommand[] = [];
  const badYarn: string[] = [];
  const imports: Reference[] = [];
  const missingImports: string[] = [];

  const pending: { reference: Reference & { path: string }; candidates: string[] }[] = [];
  for (const file of files) {
    const text = readFileSync(join(repoRoot, file), 'utf8');
    const fileBases = bases(file, text);
    const code = codeIn(file, text);
    const { spans, shell } = code;

    imports.push(...code.imports);
    for (const imported of code.imports) {
      const absolute = join(repoRoot, dirname(file), imported.text);
      if (!existsSync(absolute)) {
        missingImports.push(`${file}:${imported.line} @${imported.text}`);
      }
    }

    for (const span of spans) {
      const allowed = ALLOWLIST.find(entry => entry.file === file && entry.reference === span.text);
      if (allowed) {
        allowlisted.add(allowed);
        continue;
      }
      const path = asPath(span.text, fileBases);
      if (path) {
        const reference = { ...span, path };
        paths.push(reference);
        pending.push({ reference, candidates: candidates(path, fileBases) });
      }
    }

    const ownPackage = packageRoot(dirname(join(repoRoot, file)));
    for (const reference of [...spans, ...shell]) {
      for (const command of yarnCommands(reference)) {
        yarn.push(command);
        const problem = yarnProblem(command, all, ownPackage);
        if (problem) badYarn.push(`${command.file}:${command.line} \`${command.text}\`: ${problem}`);
      }
    }
  }

  /**
   * Repo-relative, with a trailing slash kept: git can only tell that a path that does not exist
   * is a directory (and so matched by `dist/`) from that slash. Null when outside the repo.
   */
  const inRepo = (absolute: string) => {
    const rel = toPosix(relative(repoRoot, absolute));
    if (rel === '' || rel === '..' || rel.startsWith('../')) return null;
    return /[/\\]$/.test(absolute) ? `${rel}/` : rel;
  };
  const ignored = gitIgnored([
    ...new Set(
      pending.flatMap(({ candidates: found }) =>
        found.map(inRepo).filter((rel): rel is string => rel !== null),
      ),
    ),
  ]);

  const missingPaths = [
    ...brokenSkillLinks.map(link => `${link}: links to no SKILL.md`),
    ...missingImports.map(found => `${found}: imports nothing`),
    ...pending
      .filter(({ candidates: found }) => {
        // Generated: a fresh checkout has none of it, so whether it exists here proves nothing.
        if (found.some(absolute => ignored.has(inRepo(absolute) ?? ''))) return false;
        return !found.some(absolute => existsSync(absolute));
      })
      .map(({ reference }) => `${reference.file}:${reference.line} \`${reference.text}\``),
  ];

  return { files, imports, paths, missingPaths, yarn, badYarn, allowlisted };
}

const result = scan();

describe('agent instruction files', () => {
  it('finds the files it checks', () => {
    // A filter that silently matched nothing would make every check below pass on nothing.
    expect(result.files).toEqual(
      expect.arrayContaining([
        'CLAUDE.md',
        'packages/server/CLAUDE.md',
        'packages/client/CLAUDE.md',
        '.claude/rules/graphql-server.md',
        '.claude/agents/code-reviewer.md',
        '.claude/skills/review-pr/SKILL.md',
        '.claude/commands/generate.md',
        // A plugin's skill, linked into .claude/skills/ and checked at its source.
        'plugins/israeli-payroll/skills/israeli-monthly-payroll/SKILL.md',
      ]),
    );
    expect(result.files.some(file => file.startsWith('.claude/worktrees/'))).toBe(false);
    expect(result.files.some(file => file.startsWith('packages/old-accounter/'))).toBe(false);
  });

  describe('references', () => {
    it('finds the references it checks', () => {
      expect(result.paths.map(found => `${found.file} ${found.path}`)).toEqual(
        expect.arrayContaining([
          'CLAUDE.md scripts/__tests__/postgres-version.test.ts',
          'packages/server/CLAUDE.md src/plugins/agent-plugins.ts',
        ]),
      );
      expect(result.imports.map(found => `${found.file} ${found.text}`)).toContain(
        'CLAUDE.md README.md',
      );
      expect(result.yarn.map(found => `${found.file} ${found.workspace ?? ''} ${found.name}`)).toEqual(
        expect.arrayContaining([
          'CLAUDE.md  generate',
          'packages/server/CLAUDE.md @accounter/server typecheck',
        ]),
      );
    });

    it('names only repo paths that exist', () => {
      expect(
        result.missingPaths,
        'These backticked paths resolve to nothing from the repo root, the file, or its package. ' +
          'Fix the reference, or add it to ALLOWLIST in this file with the reason it is not meant to resolve.',
      ).toEqual([]);
    });

    it('names only yarn scripts that exist', () => {
      expect(result.badYarn).toEqual([]);
    });

    it('keeps no allowlist entry that matches nothing', () => {
      const stale = ALLOWLIST.filter(
        entry => existsSync(join(repoRoot, entry.file)) && !result.allowlisted.has(entry),
      ).map(entry => `${entry.file}: \`${entry.reference}\``);

      expect(stale, 'The reference is gone: remove its entry from ALLOWLIST.').toEqual([]);
    });
  });

  it('holds no invisible or direction-changing characters', () => {
    const found = result.files.flatMap(file =>
      readFileSync(join(repoRoot, file), 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          [...line].flatMap((char, column) => {
            const code = char.codePointAt(0)!;
            const hit = INVISIBLE.find(range => code >= range.from && code <= range.to);
            const hex = code.toString(16).toUpperCase().padStart(4, '0');
            return hit ? [`${file}:${index + 1}:${column + 1} U+${hex} (${hit.kind})`] : [];
          }),
        ),
    );

    expect(
      found,
      'Instruction files are read by agents as instructions, and these characters do not show in ' +
        'a diff. Remove them; if one is truly needed, write it as an escape in a code block.',
    ).toEqual([]);
  });

  it(`keeps every CLAUDE.md within ${CLAUDE_MD_MAX_LINES} lines`, () => {
    const tooLong = result.files
      .filter(file => file === 'CLAUDE.md' || file.endsWith('/CLAUDE.md'))
      .map(file => {
        const text = readFileSync(join(repoRoot, file), 'utf8');
        const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
        return { file, lines };
      })
      .filter(({ lines }) => lines > CLAUDE_MD_MAX_LINES)
      .map(({ file, lines }) => `${file}: ${lines} lines`);

    expect(
      tooLong,
      `Longer files are followed less reliably. Move package detail into packages/<name>/CLAUDE.md ` +
        `and path-scoped conventions into .claude/rules/.`,
    ).toEqual([]);
  });
});
