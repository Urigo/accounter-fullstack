/**
 * Names, slots, ports and arguments for `yarn stack` (`./cli.ts`).
 *
 * Kept free of side effects (no .env loading, no `pg`, no processes), so the unit test exercises it
 * without a database or a shell.
 */
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';

export const STACK_COMMAND = 'yarn stack';

/** Slots 1..9. Slot 0 is the plain `yarn server:dev` / `yarn client:dev` pair on 4000 and 3001. */
export const MIN_SLOT = 1;
export const MAX_SLOT = 9;

/**
 * A slot's ports: the server on `4000 + 10k`, the client on `3001 + 10k`. They stay clear of the
 * plain dev pair (4000, 3001), the e2e suite (4183) and the benchmark previews (4191, 4192).
 */
export function slotPorts(slot: number): { server: number; client: number } {
  if (!Number.isInteger(slot) || slot < MIN_SLOT || slot > MAX_SLOT) {
    throw new Error(`A slot is a whole number from ${MIN_SLOT} to ${MAX_SLOT}, got: ${slot}`);
  }
  return { server: 4000 + 10 * slot, client: 3001 + 10 * slot };
}

/** A stack's name: lower-case letters, digits and dashes, starting with a letter or digit. */
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

export function assertStackName(name: string): void {
  if (!NAME_PATTERN.test(name)) {
    throw new Error(
      `A stack name is 1 to 40 lower-case letters, digits and dashes, starting with a letter or ` +
        `digit; got: "${name}". Pass --name <name>.`,
    );
  }
}

/**
 * The default name: the checkout's folder, made to fit the name rules. A worktree folder is
 * usually named after its branch, which is what tells two stacks apart.
 */
export function defaultStackName(checkoutPath: string): string {
  const slug = basename(checkoutPath)
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug === '' ? 'stack' : slug;
}

/** Every database `yarn stack` creates, and the only ones `down` will drop. */
export const STACK_DATABASE_PREFIX = 'accounter_stack_';
const STACK_DATABASE_PATTERN = /^accounter_stack_[a-z0-9_]{1,40}$/;

/** A name has no underscores, so two names never map to one database. */
export function stackDatabaseName(name: string): string {
  assertStackName(name);
  return `${STACK_DATABASE_PREFIX}${name.replaceAll('-', '_')}`;
}

export function isStackDatabaseName(database: string): boolean {
  return STACK_DATABASE_PATTERN.test(database);
}

/** Where the stacks' state files and logs live: outside every checkout, shared by all of them. */
export function stacksDirectory(env: NodeJS.ProcessEnv): string {
  const configured = env.ACCOUNTER_STACKS_DIR?.trim();
  return configured || join(homedir(), '.accounter-stacks');
}

export type StackState = {
  name: string;
  slot: number;
  /** The checkout (usually a git worktree) the stack runs from. */
  checkout: string;
  branch: string | null;
  database: string;
  serverPort: number;
  clientPort: number;
  /** The tenant's business name, and the ids `yarn local:tenant` derived from it. */
  business: string;
  businessId: string;
  ownerUserId: string;
  /** The server's and the client's process group leaders; `null` until started. */
  processes: { server: TrackedProcess | null; client: TrackedProcess | null };
  createdAt: string;
};

/**
 * A process the stack started: its id and its start time as `ps -o lstart=` gives it. An id
 * alone is not enough to signal it later: after a reboot, or once ids wrap around, the same id
 * can belong to an unrelated program.
 */
export type TrackedProcess = { pid: number; started: string };

/**
 * Parse `ps -o pgid= -o lstart= -p <pid>` (run with `LC_ALL=C`): the process group and the start
 * time, whitespace collapsed. `null` for no output, which is what `ps` gives for no such process.
 */
export function parseProcessInfo(output: string): { pgid: number; started: string } | null {
  const match = /^\s*(\d+)\s+(\S.*?)\s*$/.exec(output);
  if (!match) {
    return null;
  }
  return { pgid: Number(match[1]), started: match[2].replaceAll(/\s+/g, ' ') };
}

/**
 * Whether `info` (from `parseProcessInfo`) is still the process the stack started: the same
 * start time, and still the leader of its own process group, which `down` signals as a whole.
 */
export function isSameProcess(
  tracked: TrackedProcess,
  info: { pgid: number; started: string } | null,
): boolean {
  return info !== null && info.pgid === tracked.pid && info.started === tracked.started;
}

/** The URLs a stack serves. */
export function stackUrls(state: Pick<StackState, 'serverPort' | 'clientPort'>) {
  return {
    graphql: `http://localhost:${state.serverPort}/graphql`,
    client: `http://localhost:${state.clientPort}`,
  };
}

/**
 * The lowest free slot: not held by another stack's state, and not refused by `isPortFree` (another
 * program on one of its ports). `undefined` when all are taken.
 */
export async function pickSlot(
  taken: ReadonlySet<number>,
  isPortFree: (port: number) => Promise<boolean>,
): Promise<number | undefined> {
  for (let slot = MIN_SLOT; slot <= MAX_SLOT; slot++) {
    if (taken.has(slot)) {
      continue;
    }
    const { server, client } = slotPorts(slot);
    if ((await isPortFree(server)) && (await isPortFree(client))) {
      return slot;
    }
  }
  return undefined;
}

export const DEFAULT_TENANT_NAME = 'Local Business';

export const USAGE = `Usage:
  ${STACK_COMMAND} up [--name <name>] [--business <name>] [--fresh] [--no-install] [--no-codegen]
  ${STACK_COMMAND} ls
  ${STACK_COMMAND} down [<name>] [--keep-db] [--remove-worktree] [--force]
  ${STACK_COMMAND} logs [<name>] [server|client]

A local stack is a database, a server and a client for one checkout (usually a git worktree),
running next to other checkouts' stacks. Each stack gets a slot from ${MIN_SLOT} to ${MAX_SLOT}: its
server listens on 4000 + 10 x slot and its client on 3001 + 10 x slot.

up      Run this checkout's stack, or report it if it is already running:
          1. yarn install (skip with --no-install);
          2. start the shared dev Postgres (docker/docker-compose.dev.yml of the main checkout)
             if nothing answers on localhost:5432;
          3. create ${STACK_DATABASE_PREFIX}<name> (--fresh drops it first), apply this
             checkout's migrations, and seed a dev-auth tenant (yarn local:tenant);
          4. yarn generate and yarn build:tools against that database (skip with --no-codegen);
          5. start the server (yarn server:dev, with dev auth) and the client (vite) in the
             background, and wait until both answer.
        --name defaults to the checkout's folder name. --business names the tenant
        (default: the stack's own, or "${DEFAULT_TENANT_NAME}" for a new stack).
ls      List every stack: name, checkout, database, URLs and whether it is running.
down    Stop a stack's server and client, drop its database (--keep-db keeps it) and forget it.
        --remove-worktree also runs git worktree remove on its checkout (never the main
        checkout); add --force to remove one with uncommitted changes.
        <name> defaults to this checkout's stack.
logs    Follow a stack's server log, client log, or both.

Nothing reads the repo .env: the server and the client get every setting on their command line,
with Auth0 off and dev auth on. The data is a fresh local tenant, never a production copy.
State and logs: ~/.accounter-stacks (ACCOUNTER_STACKS_DIR overrides).`;

export type StackCommand =
  | { command: 'help' }
  | {
      command: 'up';
      name: string | undefined;
      /** `undefined` when not passed: `up` keeps the stack's own business, or the default. */
      business: string | undefined;
      fresh: boolean;
      install: boolean;
      codegen: boolean;
    }
  | { command: 'ls' }
  | {
      command: 'down';
      name: string | undefined;
      keepDb: boolean;
      removeWorktree: boolean;
      force: boolean;
    }
  | { command: 'logs'; name: string | undefined; which: 'server' | 'client' | 'both' };

/** Parse `process.argv.slice(2)`. Throws on anything unknown. */
export function parseStackArgs(argv: readonly string[]): StackCommand {
  const [command, ...rest] = argv;
  if (command === undefined || command === 'help' || command === '-h' || command === '--help') {
    return { command: 'help' };
  }

  switch (command) {
    case 'up': {
      const { values, positionals } = parseArgs({
        args: rest,
        options: {
          name: { type: 'string' },
          business: { type: 'string' },
          fresh: { type: 'boolean', default: false },
          'no-install': { type: 'boolean', default: false },
          'no-codegen': { type: 'boolean', default: false },
        },
        allowPositionals: true,
        strict: true,
      });
      refuseExtra(positionals, 0, 'up');
      const name = values.name?.trim();
      if (name !== undefined) {
        assertStackName(name);
      }
      const business = values.business?.trim();
      if (business === '') {
        throw new Error('--business cannot be empty.');
      }
      return {
        command: 'up',
        name,
        business,
        fresh: values.fresh ?? false,
        install: !values['no-install'],
        codegen: !values['no-codegen'],
      };
    }
    case 'ls': {
      refuseExtra(rest, 0, 'ls');
      return { command: 'ls' };
    }
    case 'down': {
      const { values, positionals } = parseArgs({
        args: rest,
        options: {
          'keep-db': { type: 'boolean', default: false },
          'remove-worktree': { type: 'boolean', default: false },
          force: { type: 'boolean', default: false },
        },
        allowPositionals: true,
        strict: true,
      });
      refuseExtra(positionals, 1, 'down');
      const name = positionals[0];
      if (name !== undefined) {
        assertStackName(name);
      }
      if (values.force && !values['remove-worktree']) {
        throw new Error('--force only applies with --remove-worktree.');
      }
      return {
        command: 'down',
        name,
        keepDb: values['keep-db'] ?? false,
        removeWorktree: values['remove-worktree'] ?? false,
        force: values.force ?? false,
      };
    }
    case 'logs': {
      refuseExtra(rest, 2, 'logs');
      let name: string | undefined;
      let which: 'server' | 'client' | 'both' = 'both';
      for (const arg of rest) {
        if (arg === 'server' || arg === 'client') {
          which = arg;
        } else if (name === undefined) {
          assertStackName(arg);
          name = arg;
        } else {
          throw new Error(`Unexpected argument: ${arg}`);
        }
      }
      return { command: 'logs', name, which };
    }
    default:
      throw new Error(`Unknown command: ${command}. Run ${STACK_COMMAND} help.`);
  }
}

function refuseExtra(args: readonly string[], allowed: number, command: string): void {
  if (args.length > allowed) {
    throw new Error(`Unexpected argument for ${command}: ${args[allowed]}`);
  }
}

/**
 * Settings that must reach neither the server nor the client from the caller's shell or a `.env`
 * file: the env loader never overrides a variable that is set, even to an empty string, so setting these
 * to `''` shuts out whatever a `.env` would have said.
 */
export const ISOLATED_ENV: Readonly<Record<string, string>> = {
  TEST_ENV_FILE: '/dev/null',
  AUTH0_DOMAIN: '',
  AUTH0_AUDIENCE: '',
  AUTH0_CLIENT_ID: '',
  AUTH0_CLIENT_SECRET: '',
  AUTH0_MANAGEMENT_AUDIENCE: '',
  AUTH0_FRONTEND_CLIENT_ID: '',
  HIVE_TOKEN: '',
  OTEL_ENABLED: '0',
};

export type StackConnection = {
  host: string;
  port: number;
  user: string;
  password: string;
  ssl: boolean;
};

/** `POSTGRES_*` for anything that should reach exactly this stack's database. */
export function postgresEnv(connection: StackConnection, database: string): Record<string, string> {
  return {
    POSTGRES_HOST: connection.host,
    POSTGRES_PORT: String(connection.port),
    POSTGRES_USER: connection.user,
    POSTGRES_PASSWORD: connection.password,
    POSTGRES_DB: database,
    POSTGRES_SSL: connection.ssl ? '1' : '0',
    PGHOST: connection.host,
  };
}

/** The server's settings: this stack's database and port, dev auth on, nothing from `.env`. */
export function serverEnv(
  connection: StackConnection,
  state: Pick<StackState, 'database' | 'serverPort' | 'clientPort'>,
): Record<string, string> {
  return {
    ...ISOLATED_ENV,
    ...postgresEnv(connection, state.database),
    SERVER_PORT: String(state.serverPort),
    FRONTEND_URL: stackUrls(state).client,
    ALLOW_DEV_AUTH: '1',
    // A throwaway key: the stack's database holds no credentials that another key encrypted.
    CREDENTIALS_ENCRYPTION_KEY: '0'.repeat(64),
    EXCHANGE_RATES_SYNC_ENABLED: '0',
    PRICE_INDEX_SYNC_ENABLED: '0',
    NODE_ENV: 'development',
  };
}

/** The client's settings, inlined by `build-env.ts`: dev auth as the stack's owner. */
export function clientEnv(
  state: Pick<StackState, 'serverPort' | 'clientPort' | 'ownerUserId'>,
): Record<string, string> {
  return {
    ...ISOLATED_ENV,
    ALLOW_DEV_AUTH: '1',
    DEV_AUTH_USER_ID: state.ownerUserId,
    GRAPHQL_URL: stackUrls(state).graphql,
  };
}
