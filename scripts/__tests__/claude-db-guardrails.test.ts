import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PER_COMMAND_OPT_INS } from '../../packages/migrations/src/local-db-guard.js';

/**
 * `.claude/settings.json` is what every Claude Code session in this repo starts with. Four
 * things in it are there so that an agent is never what points a command at a deployed
 * database, or reads production's data:
 *
 * - `ENFORCE_LOCAL_DB=1` in every session's environment, so `migration:run` refuses a
 *   non-local database instead of warning;
 * - no reading of env files, which is where a deployed database's credentials would be;
 * - a hook that makes a person confirm any command that sets a per-command opt-in;
 * - a hook that denies any command naming a local copy of production (`yarn db:fetch-prod`), and
 *   fetching one with the person's Azure login.
 *
 * These tests keep the four in place and run the hook scripts themselves. Nothing here connects
 * to anything: each hook is a pure function of the text it is handed.
 */

const repoRoot = join(import.meta.dirname, '../..');
const HOOK = '.claude/hooks/ask-before-db-opt-in.mjs';
const PROD_COPY_HOOK = '.claude/hooks/deny-prod-copy-access.mjs';

/** Every tool that runs a shell command. Each passes it as `tool_input.command`. */
const SHELL_TOOLS = ['Bash', 'PowerShell', 'Monitor', 'mcp__terminal__run_in_terminal'];

/** The names an env file with real credentials usually has. */
const USUAL_ENV_FILE_NAMES = [
  '.env',
  '.env.local',
  '.env.*.local',
  '.env.test',
  '.env.development',
  '.env.staging',
  '.env.production',
  '.dev.vars',
];

type Settings = {
  env?: Record<string, string>;
  permissions: { allow: string[]; deny: string[]; ask?: string[] };
  hooks: Record<
    string,
    Array<{ matcher?: string; hooks: Array<{ type: string; command?: string }> }>
  >;
};
const settings = JSON.parse(
  readFileSync(join(repoRoot, '.claude/settings.json'), 'utf8'),
) as Settings;

function runHook(stdin: string, hook = HOOK): { status: number | null; stdout: string } {
  const result = spawnSync(process.execPath, [join(repoRoot, hook)], {
    input: stdin,
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout };
}

/** What the hook answers for one command, or undefined when it says nothing. */
function decisionFor(
  command: string,
  toolName = 'Bash',
  hook = HOOK,
): { permissionDecision: string; permissionDecisionReason: string } | undefined {
  const { status, stdout } = runHook(
    JSON.stringify({ tool_name: toolName, tool_input: { command } }),
    hook,
  );
  expect(status, command).toBe(0);
  if (stdout === '') return undefined;
  const { hookSpecificOutput } = JSON.parse(stdout) as {
    hookSpecificOutput: {
      hookEventName: string;
      permissionDecision: string;
      permissionDecisionReason: string;
    };
  };
  expect(hookSpecificOutput.hookEventName).toBe('PreToolUse');
  return hookSpecificOutput;
}

/** The env file paths one file tool is denied, in the order the settings file lists them. */
function deniedPaths(tool: 'Read' | 'Edit'): string[] {
  return settings.permissions.deny
    .filter(rule => rule.startsWith(`${tool}(`))
    .map(rule => rule.slice(tool.length + 1, -1))
    .filter(path => /(^|\/)!?\.(env|dev\.vars)/.test(path));
}

/** A file name pattern whose only wildcard is `*`, as a test on a file's base name. */
function nameMatcher(pattern: string): RegExp {
  const literal = pattern.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${literal.join('[^/]*')}$`);
}

const ANYWHERE = '//**/';

// Whether the Read rules deny a file of this name, by the matching the Claude Code docs
// describe (https://code.claude.com/docs/en/permissions, "Read and Edit"):
//
// - a rule that starts with `//` is anchored at the filesystem root, so it matches the name
//   wherever the file is;
// - a bare name matches at any depth, but only at or under the session's directory;
// - `!name` carves its matches out of the bare rules listed before it. It cannot reach a
//   `//` rule.
function readDenied(fileName: string, where: 'in the session directory' | 'elsewhere'): boolean {
  let deniedByBareRule = false;
  for (const path of deniedPaths('Read')) {
    if (path.startsWith(ANYWHERE)) {
      if (nameMatcher(path.slice(ANYWHERE.length)).test(fileName)) return true;
    } else if (where === 'elsewhere') {
      continue;
    } else if (path.startsWith('!')) {
      if (nameMatcher(path.slice(1)).test(fileName)) deniedByBareRule = false;
    } else if (nameMatcher(path).test(fileName)) {
      deniedByBareRule = true;
    }
  }
  return deniedByBareRule;
}

describe('.claude/settings.json database guardrails', () => {
  it('puts ENFORCE_LOCAL_DB=1 in every session', () => {
    expect(settings.env?.['ENFORCE_LOCAL_DB']).toBe('1');
  });

  it('denies editing and reading the same env files', () => {
    expect(deniedPaths('Read')).toEqual(deniedPaths('Edit'));
  });

  it('only uses the rule shapes that readDenied above understands', () => {
    for (const path of deniedPaths('Read')) {
      expect(path.startsWith(ANYWHERE) ? path.slice(ANYWHERE.length) : path, path).toMatch(
        /^!?[^/!]+$/,
      );
    }
  });

  // A bare rule stops at the session's directory. A session in a git worktree has the main
  // checkout's `.env`, the one that holds real credentials, above its own directory.
  it.each(USUAL_ENV_FILE_NAMES)('denies %s anywhere on the machine', name => {
    expect(deniedPaths('Read')).toContain(`${ANYWHERE}${name}`);
  });

  it.each(['.env', '.env.local', '.env.development.local', '.env.production', '.dev.vars'])(
    'denies reading %s in the session directory and outside it',
    fileName => {
      expect(readDenied(fileName, 'in the session directory')).toBe(true);
      expect(readDenied(fileName, 'elsewhere')).toBe(true);
    },
  );

  // `.gitignore` ignores `.env*`, so credentials can sit under any such name, a per-target
  // copy kept next to `.env` for one. Only a catch-all covers those names, and it has to be a
  // bare rule, because the templates are carved back out of it.
  it.each(['.env.azure', '.env.production.bak', '.envrc', '.dev.vars.staging'])(
    'denies reading %s in the session directory',
    fileName => {
      expect(readDenied(fileName, 'in the session directory')).toBe(true);
    },
  );

  it('leaves every tracked env file, the templates, readable', () => {
    const listed = spawnSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' });
    expect(listed.status).toBe(0);
    const tracked = listed.stdout
      .split('\n')
      .filter(file => /^\.(env|dev\.vars)/.test(basename(file)));

    // `.env.template` in the root and in the packages, and the gateway's `.dev.vars.example`.
    expect(tracked).toContain('.env.template');
    expect(tracked).toContain('packages/email-ingestion-gateway/.dev.vars.example');
    for (const file of tracked) {
      expect(readDenied(basename(file), 'in the session directory'), file).toBe(false);
      expect(readDenied(basename(file), 'elsewhere'), file).toBe(false);
    }
    // No package has one today, but the allow list already treats it as a template.
    expect(readDenied('.env.example', 'in the session directory')).toBe(false);
  });

  it.each([HOOK, PROD_COPY_HOOK])('runs %s before every tool that runs a shell command', file => {
    const entries = (settings.hooks['PreToolUse'] ?? []).filter(entry =>
      entry.hooks.some(hook => hook.command?.includes(file)),
    );
    expect(entries).toHaveLength(1);

    // Tool names joined by `|` are matched as exact names. Any other character would make the
    // matcher a regular expression.
    const matcher = entries[0]?.matcher ?? '';
    expect(matcher).toMatch(/^\w+(\|\w+)*$/);
    for (const tool of SHELL_TOOLS) {
      expect(matcher.split('|'), tool).toContain(tool);
    }
  });

  it('allows no command that would take the opt-ins for granted', () => {
    // An allow rule that names an opt-in would approve the command before anyone is asked.
    for (const rule of settings.permissions.allow) {
      for (const name of PER_COMMAND_OPT_INS) {
        expect(rule).not.toContain(name);
      }
    }
  });
});

describe('ask-before-db-opt-in hook', () => {
  it.each(PER_COMMAND_OPT_INS)('asks before a command that sets %s', name => {
    const commands = [
      `${name}=1 yarn test`,
      `POSTGRES_HOST=db.example.invalid ${name}=accounter yarn seed:staging-demo`,
      `export ${name}=1`,
      `env ${name}=1 yarn vitest run`,
      `cd packages/server && ${name}=1 yarn test`,
      `echo start; ${name}="1" node scripts/x.js`,
      `yarn build &&\n${name}=1 yarn seed:production`,
    ];

    for (const command of commands) {
      const decision = decisionFor(command);

      expect(decision?.permissionDecision, command).toBe('ask');
      expect(decision?.permissionDecisionReason, command).toContain(`sets ${name}.`);
    }
  });

  it('names every opt-in a command sets, each under its own name', () => {
    const decision = decisionFor(
      'ALLOW_DEMO_SEED_DATABASE=accounter_uat ALLOW_REMOTE_DB=1 ALLOW_DEMO_SEED=1 yarn seed:staging-demo',
    );

    expect(decision?.permissionDecisionReason).toContain(
      'sets ALLOW_REMOTE_DB and ALLOW_DEMO_SEED and ALLOW_DEMO_SEED_DATABASE.',
    );
    // The longer name is not also counted as the shorter one it starts with.
    expect(
      decisionFor('ALLOW_DEMO_SEED_DATABASE=accounter_uat true')?.permissionDecisionReason,
    ).toContain('sets ALLOW_DEMO_SEED_DATABASE. That is a per-command database opt-in');
  });

  it.each(SHELL_TOOLS)('answers the same when %s sends the command', toolName => {
    expect(
      decisionFor('ALLOW_REMOTE_DB=1 yarn seed:staging-demo', toolName)?.permissionDecision,
    ).toBe('ask');
    expect(decisionFor('yarn seed:staging-demo', toolName)).toBeUndefined();
  });

  it('says nothing for a Monitor call that opens a WebSocket and runs no command', () => {
    const stdin = JSON.stringify({
      tool_name: 'Monitor',
      tool_input: { ws: { url: 'wss://events.example.invalid/stream' }, description: 'events' },
    });

    expect(runHook(stdin)).toEqual({ status: 0, stdout: '' });
  });

  it('says nothing for a command that sets none', () => {
    const commands = [
      'yarn test',
      'ENFORCE_LOCAL_DB=1 yarn workspace @accounter-helper/migrations migration:run',
      'POSTGRES_HOST=localhost POSTGRES_PORT=5432 yarn vitest run --project unit',
      'echo "$ALLOW_REMOTE_DB"',
      'git grep -n ALLOW_DEMO_SEED',
      'XALLOW_REMOTE_DB=1 true',
      'ALLOW_REMOTE_DBX=1 true',
      'MY_ALLOW_DEMO_SEED=1 true',
    ];

    for (const command of commands) {
      expect(decisionFor(command), command).toBeUndefined();
    }
  });

  it('stays silent and exits 0 on input it does not understand', () => {
    for (const stdin of [
      '',
      'not json',
      '[]',
      '{}',
      '{"tool_input":{}}',
      '{"tool_input":{"command":42}}',
    ]) {
      expect(runHook(stdin), JSON.stringify(stdin)).toEqual({ status: 0, stdout: '' });
    }
  });
});

describe('deny-prod-copy-access hook', () => {
  const copyDecision = (command: string, toolName = 'Bash') =>
    decisionFor(command, toolName, PROD_COPY_HOOK);

  it('denies a command that names a local copy of production', () => {
    const commands = [
      'docker exec abc psql -U postgres -d accounter_prod_20261202_1309 -c "select 1"',
      'POSTGRES_DB=accounter_prod_20261202_1309 yarn server:dev',
      'psql "postgres://postgres:postgres@localhost:5432/accounter_prod_20261202_1309"',
      'psql -c "select datname from pg_database where datname like \'ACCOUNTER_PROD_%\'"',
      'pg_dump -d accounter_prod_20261202_1309 > /tmp/copy.sql',
      // Only a drop on its own is let through, so a query cannot ride along with one.
      'yarn db:fetch-prod drop accounter_prod_20261202_1309 && psql -d accounter_prod_20261202_1309',
      'yarn db:fetch-prod drop accounter_prod_20261202_1309\npsql -d accounter_prod_20261202_1309',
      // Locking down or migrating a copy connects to it and reports what it finds; the person runs
      // those.
      'yarn db:fetch-prod lockdown accounter_prod_20261202_1309',
      'yarn db:fetch-prod migrate accounter_prod_20261202_1309',
    ];

    for (const command of commands) {
      const decision = copyDecision(command);

      expect(decision?.permissionDecision, command).toBe('deny');
      expect(decision?.permissionDecisionReason, command).toContain('accounter_prod_*');
    }
  });

  it('lets a command that only drops one copy through', () => {
    for (const command of [
      'yarn db:fetch-prod drop accounter_prod_20261202_1309',
      'bash scripts/fetch-prod-db.sh drop accounter_prod_20261202_1309',
      './scripts/fetch-prod-db.sh drop accounter_prod_20261202_1309',
    ]) {
      expect(copyDecision(command), command).toBeUndefined();
    }
  });

  it.each(SHELL_TOOLS)('answers the same when %s sends the command', toolName => {
    expect(copyDecision('psql -d accounter_prod_20261202_1309', toolName)?.permissionDecision).toBe(
      'deny',
    );
    expect(copyDecision('psql -d accounter', toolName)).toBeUndefined();
  });

  it("denies fetching a copy with the person's Azure login", () => {
    for (const command of [
      'yarn db:fetch-prod --az',
      'yarn db:fetch-prod --keep-dump --az',
      'yarn db:fetch-prod "--az"',
      'PROD_DUMP_HOST=example.test PROD_DUMP_DB=books yarn db:fetch-prod --az > /tmp/fetch.log 2>&1',
      'cd /tmp && bash /repo/scripts/fetch-prod-db.sh --az',
      './scripts/fetch-prod-db.sh --az',
    ]) {
      const decision = copyDecision(command);

      expect(decision?.permissionDecision, command).toBe('deny');
      expect(decision?.permissionDecisionReason, command).toContain('Azure login');
    }
  });

  it('says nothing for a command that names no copy', () => {
    for (const command of [
      'yarn test',
      'yarn db:fetch-prod list',
      'yarn db:fetch-prod --help',
      // Work on the script itself, also next to an Azure command of its own.
      'git diff scripts/fetch-prod-db.sh',
      'bash -n scripts/fetch-prod-db.sh && az --version',
      'POSTGRES_DB=accounter yarn server:dev',
      'psql -d accounter_test -c "select 1"',
    ]) {
      expect(copyDecision(command), command).toBeUndefined();
    }
  });

  it('stays silent and exits 0 on input it does not understand', () => {
    for (const stdin of ['', 'not json', '[]', '{}', '{"tool_input":{"command":42}}']) {
      expect(runHook(stdin, PROD_COPY_HOOK), JSON.stringify(stdin)).toEqual({
        status: 0,
        stdout: '',
      });
    }
  });
});

describe('fetch-prod-db.sh', () => {
  it.each(['', '--az', '--firewall', '--keep-dump --az'])(
    'copies production only from a terminal, so that a person starts it (%s)',
    args => {
      const { status, stderr } = spawnSync(
        'bash',
        [join(repoRoot, 'scripts/fetch-prod-db.sh'), ...args.split(' ').filter(Boolean)],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          // Neither docker nor az is on this path, so nothing starts even without the check.
          env: { PATH: '/usr/bin:/bin', PROD_DUMP_HOST: 'example.test', PROD_DUMP_DB: 'books' },
        },
      );

      expect(stderr).toContain('a person starts every copy of production');
      expect(status).toBe(1);
    },
  );
});
