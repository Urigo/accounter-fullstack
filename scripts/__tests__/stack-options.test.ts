import { describe, expect, it } from 'vitest';
import {
  assertStackName,
  clientEnv,
  defaultStackName,
  isSameProcess,
  isStackDatabaseName,
  parseProcessInfo,
  parseStackArgs,
  pickSlot,
  serverEnv,
  slotPorts,
  stackDatabaseName,
  stacksDirectory,
  type StackConnection,
} from '../stack/options.js';

/**
 * `yarn stack` creates and drops databases and binds ports next to other stacks. These pin the
 * names it may touch, the ports each slot gets, and the settings that keep `.env` out.
 */

describe('slotPorts', () => {
  it('spaces the slots ten apart, clear of the plain dev pair and the e2e ports', () => {
    expect(slotPorts(1)).toEqual({ server: 4010, client: 3011 });
    expect(slotPorts(9)).toEqual({ server: 4090, client: 3091 });
    const used = Array.from({ length: 9 }, (_, index) => slotPorts(index + 1)).flatMap(ports => [
      ports.server,
      ports.client,
    ]);
    expect(new Set(used).size).toBe(18);
    for (const reserved of [4000, 3001, 4183, 4191, 4192]) {
      expect(used).not.toContain(reserved);
    }
  });

  it.each([0, 10, 1.5])('refuses slot %s', slot => {
    expect(() => slotPorts(slot)).toThrow('A slot is a whole number');
  });
});

describe('names', () => {
  it('derives the default from the checkout folder', () => {
    expect(defaultStackName('/repo/.claude/worktrees/Fix_Payroll.2')).toBe('fix-payroll-2');
    expect(defaultStackName('/x/--weird--')).toBe('weird');
    expect(defaultStackName('/x/___')).toBe('stack');
    expect(defaultStackName(`/x/${'a'.repeat(39)}-b`)).toBe('a'.repeat(39));
  });

  it('accepts only lower-case letters, digits and dashes', () => {
    expect(() => assertStackName('fix-payroll-2')).not.toThrow();
    for (const bad of ['', '-x', 'Fix', 'a_b', 'a b', 'a;drop', 'x'.repeat(41)]) {
      expect(() => assertStackName(bad)).toThrow('A stack name is');
    }
  });

  it('maps a name to its own database, and only those are stack databases', () => {
    expect(stackDatabaseName('fix-payroll-2')).toBe('accounter_stack_fix_payroll_2');
    expect(isStackDatabaseName('accounter_stack_fix_payroll_2')).toBe(true);
    for (const other of [
      'accounter',
      'accounter_test',
      'accounter_e2e',
      'accounter_prod_20261202_1309',
      'accounter_stack_',
      'accounter_stack_X',
      'accounter_stack_a"; drop',
    ]) {
      expect(isStackDatabaseName(other)).toBe(false);
    }
  });
});

describe('stacksDirectory', () => {
  it('lives in the home folder unless overridden', () => {
    expect(stacksDirectory({})).toMatch(/\.accounter-stacks$/);
    expect(stacksDirectory({ ACCOUNTER_STACKS_DIR: ' /tmp/stacks ' })).toBe('/tmp/stacks');
  });
});

describe('pickSlot', () => {
  it('takes the lowest slot that no stack holds and whose ports are free', async () => {
    const busy = new Set([3021]);
    const slot = await pickSlot(new Set([1]), async port => !busy.has(port));
    expect(slot).toBe(3);
  });

  it('gives up when every slot is taken', async () => {
    expect(await pickSlot(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]), async () => true)).toBeUndefined();
  });
});

describe('parseStackArgs', () => {
  it('reads up with its defaults and options', () => {
    expect(parseStackArgs(['up'])).toEqual({
      command: 'up',
      name: undefined,
      // Not filled in, so a restart can keep the business the stack already has.
      business: undefined,
      fresh: false,
      install: true,
      codegen: true,
    });
    expect(
      parseStackArgs(['up', '--name', 'pr-1', '--business', ' Acme ', '--fresh', '--no-install']),
    ).toMatchObject({ name: 'pr-1', business: 'Acme', fresh: true, install: false, codegen: true });
  });

  it('reads down, ls and logs', () => {
    expect(parseStackArgs(['down', 'pr-1', '--remove-worktree', '--force'])).toEqual({
      command: 'down',
      name: 'pr-1',
      keepDb: false,
      removeWorktree: true,
      force: true,
    });
    expect(parseStackArgs(['down', '--keep-db'])).toMatchObject({ name: undefined, keepDb: true });
    expect(parseStackArgs(['ls'])).toEqual({ command: 'ls' });
    expect(parseStackArgs(['logs', 'pr-1', 'server'])).toEqual({
      command: 'logs',
      name: 'pr-1',
      which: 'server',
    });
    expect(parseStackArgs(['logs'])).toEqual({ command: 'logs', name: undefined, which: 'both' });
    expect(parseStackArgs([])).toEqual({ command: 'help' });
  });

  it('refuses what it does not know', () => {
    expect(() => parseStackArgs(['start'])).toThrow('Unknown command: start');
    expect(() => parseStackArgs(['up', '--name', 'Bad_Name'])).toThrow('A stack name is');
    expect(() => parseStackArgs(['up', 'extra'])).toThrow('Unexpected argument for up');
    expect(() => parseStackArgs(['down', '--force'])).toThrow('--force only applies');
    expect(() => parseStackArgs(['down', 'a', 'b'])).toThrow('Unexpected argument for down');
    expect(() => parseStackArgs(['ls', 'x'])).toThrow('Unexpected argument for ls');
    expect(() => parseStackArgs(['up', '--business', ' '])).toThrow('--business cannot be empty');
  });
});

describe('tracked processes', () => {
  const started = 'Wed Dec 16 09:55:25 2026';

  it('reads the process group and start time ps prints', () => {
    expect(parseProcessInfo(`  4242 ${started}\n`)).toEqual({ pgid: 4242, started });
    expect(parseProcessInfo('4242 Wed Dec  6 09:55:25 2026')).toEqual({
      pgid: 4242,
      started: 'Wed Dec 6 09:55:25 2026',
    });
    expect(parseProcessInfo('')).toBeNull();
  });

  it('is the same process only with the same start time, still leading its own group', () => {
    const tracked = { pid: 4242, started };
    expect(isSameProcess(tracked, { pgid: 4242, started })).toBe(true);
    // The id was reused after a reboot or a wrap-around: another program, never signalled.
    expect(isSameProcess(tracked, { pgid: 4242, started: 'Thu Dec 17 08:00:00 2026' })).toBe(false);
    // The id now belongs to a process in someone else's group.
    expect(isSameProcess(tracked, { pgid: 99, started })).toBe(false);
    expect(isSameProcess(tracked, null)).toBe(false);
    // A start time that could not be read when it was started never matches.
    expect(isSameProcess({ pid: 4242, started: '' }, { pgid: 4242, started })).toBe(false);
  });
});

describe('child settings', () => {
  const connection: StackConnection = {
    host: 'localhost',
    port: 5432,
    user: 'postgres',
    password: 'postgres',
    ssl: false,
  };
  const state = {
    database: 'accounter_stack_pr_1',
    serverPort: 4020,
    clientPort: 3021,
    ownerUserId: '00000000-0000-4000-8000-000000000001',
  };

  it('points the server at its own database and port, with nothing left for .env to fill', () => {
    const env = serverEnv(connection, state);
    expect(env).toMatchObject({
      POSTGRES_DB: 'accounter_stack_pr_1',
      POSTGRES_HOST: 'localhost',
      PGHOST: 'localhost',
      SERVER_PORT: '4020',
      FRONTEND_URL: 'http://localhost:3021',
      ALLOW_DEV_AUTH: '1',
      TEST_ENV_FILE: '/dev/null',
      OTEL_ENABLED: '0',
      AUTH0_DOMAIN: '',
      AUTH0_CLIENT_SECRET: '',
      HIVE_TOKEN: '',
    });
  });

  it('points the client at its own server, signed in as the owner', () => {
    expect(clientEnv(state)).toMatchObject({
      GRAPHQL_URL: 'http://localhost:4020/graphql',
      ALLOW_DEV_AUTH: '1',
      DEV_AUTH_USER_ID: state.ownerUserId,
      AUTH0_FRONTEND_CLIENT_ID: '',
    });
  });
});
