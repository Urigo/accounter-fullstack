/**
 * `yarn stack`: run a local database, server and client for this checkout, next to other
 * checkouts' stacks, and take them down again. See `USAGE` in `./options.ts`.
 *
 * Safety:
 * - Only the local docker compose Postgres is used (`assertLocalDatabaseOnly`, no override), and
 *   only databases named `accounter_stack_*` are created or dropped.
 * - Nothing reads the repo `.env`. The environment this process started with is captured before
 *   anything else runs, and every child gets that plus its settings spelled out (`ISOLATED_ENV`
 *   blanks Auth0, Hive and tracing, so a `.env` cannot fill them in).
 * - The shared dev container is always started from the MAIN checkout's compose file. Its data
 *   directory is relative to that file, so starting it from a worktree would recreate the
 *   container on the worktree's empty data directory.
 */
import { spawn, spawnSync, type StdioOptions } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { connect, createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import pg from 'pg';
import { assertLocalDatabaseOnly } from '../../packages/migrations/src/local-db-guard.js';
import {
  clientEnv,
  DEFAULT_TENANT_NAME,
  defaultStackName,
  isSameProcess,
  isStackDatabaseName,
  parseProcessInfo,
  parseStackArgs,
  pickSlot,
  postgresEnv,
  serverEnv,
  slotPorts,
  STACK_COMMAND,
  stackDatabaseName,
  stacksDirectory,
  stackUrls,
  USAGE,
  type StackConnection,
  type StackState,
  type TrackedProcess,
} from './options.js';

/** Captured first, so nothing a module loads later can reach the children. */
const BASE_ENV: NodeJS.ProcessEnv = { ...process.env };

/** `docker/docker-compose.dev.yml`'s database. */
const CONNECTION: StackConnection = {
  host: 'localhost',
  port: 5432,
  user: 'postgres',
  password: 'postgres',
  ssl: false,
};

const SERVER_READY_TIMEOUT_MS = 5 * 60_000;
const CLIENT_READY_TIMEOUT_MS = 2 * 60_000;

// --- output ------------------------------------------------------------------------------------

function step(message: string): void {
  console.log(`==> ${message}`);
}

function fail(message: string): never {
  throw new Error(message);
}

// --- git ---------------------------------------------------------------------------------------

function git(args: string[], cwd: string): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) {
    fail(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  }
  return result.stdout.trim();
}

function checkoutRoot(): string {
  return git(['rev-parse', '--show-toplevel'], process.cwd());
}

/** The main checkout: the one whose `.git` the worktrees share. */
function mainCheckout(from: string): string {
  return dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], from));
}

function currentBranch(checkout: string): string | null {
  const branch = git(['branch', '--show-current'], checkout);
  return branch === '' ? null : branch;
}

// --- state -------------------------------------------------------------------------------------

const STACKS_DIR = stacksDirectory(BASE_ENV);

function statePath(name: string): string {
  return join(STACKS_DIR, `${name}.json`);
}

function logPath(name: string, which: 'server' | 'client' | 'setup'): string {
  return join(STACKS_DIR, `${name}.${which}.log`);
}

function loadState(path: string): StackState {
  const state = JSON.parse(readFileSync(path, 'utf8')) as StackState;
  // A state file from before start times were recorded has bare ids, which cannot be told apart
  // from a reused id: treat those processes as gone rather than risk signalling another program.
  state.processes ??= { server: null, client: null };
  return state;
}

function readState(name: string): StackState | undefined {
  const path = statePath(name);
  return existsSync(path) ? loadState(path) : undefined;
}

function writeState(state: StackState): void {
  mkdirSync(STACKS_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(statePath(state.name), `${JSON.stringify(state, null, 2)}\n`);
}

function allStates(): StackState[] {
  if (!existsSync(STACKS_DIR)) {
    return [];
  }
  return readdirSync(STACKS_DIR)
    .filter(file => file.endsWith('.json'))
    .map(file => loadState(join(STACKS_DIR, file)))
    .sort((a, b) => a.slot - b.slot);
}

/** The stack this checkout runs, when no name is given. */
function stateForCheckout(checkout: string): StackState | undefined {
  return allStates().find(state => resolve(state.checkout) === resolve(checkout));
}

/** Held while a slot is picked and written down, so two `up`s at once never share one. */
async function withLock<T>(work: () => Promise<T>): Promise<T> {
  mkdirSync(STACKS_DIR, { recursive: true, mode: 0o700 });
  const lock = join(STACKS_DIR, '.lock');
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      // A lock older than a minute was left by a run that died.
      if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 60_000) {
        rmSync(lock, { recursive: true, force: true });
        continue;
      }
      if (Date.now() > deadline) {
        fail(`Another ${STACK_COMMAND} run holds ${lock}. Remove it if no run is in progress.`);
      }
      await new Promise(resolveWait => setTimeout(resolveWait, 200));
    }
  }
  try {
    return await work();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

// --- processes and ports -----------------------------------------------------------------------

/** The process group and start time of `pid`, or `null` if there is no such process. */
function processInfo(pid: number): { pgid: number; started: string } | null {
  const result = spawnSync('ps', ['-o', 'pgid=', '-o', 'lstart=', '-p', String(pid)], {
    // A fixed locale, so the start time reads the same on every call.
    env: { ...BASE_ENV, LC_ALL: 'C' },
    encoding: 'utf8',
  });
  return result.status === 0 ? parseProcessInfo(result.stdout) : null;
}

/** The process the stack started is still running: same id, same start time, same group. */
function isAlive(tracked: TrackedProcess | null): boolean {
  return tracked !== null && isSameProcess(tracked, processInfo(tracked.pid));
}

function answers(port: number, host: string): Promise<boolean> {
  return new Promise(resolveAnswer => {
    const socket = connect({ port, host });
    socket.setTimeout(500);
    socket.once('connect', () => {
      socket.destroy();
      resolveAnswer(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolveAnswer(false);
    });
    socket.once('error', () => resolveAnswer(false));
  });
}

function canListen(port: number): Promise<boolean> {
  return new Promise(resolveListen => {
    const server = createServer();
    server.once('error', () => resolveListen(false));
    server.listen(port, () => server.close(() => resolveListen(true)));
  });
}

/** Nothing answers on it over IPv4 or IPv6, and it can be bound on every interface. */
async function isPortFree(port: number): Promise<boolean> {
  if ((await answers(port, '127.0.0.1')) || (await answers(port, '::1'))) {
    return false;
  }
  return canListen(port);
}

/**
 * Stop a process group the stack started: TERM, then KILL after ten seconds. Does nothing unless
 * its leader is still the process the stack started, so a reused id is never signalled.
 */
async function stopGroup(tracked: TrackedProcess | null): Promise<void> {
  if (tracked === null || !isAlive(tracked)) {
    return;
  }
  const signal = (name: NodeJS.Signals) => {
    try {
      process.kill(-tracked.pid, name);
    } catch {
      // Already gone.
    }
  };
  signal('SIGTERM');
  const deadline = Date.now() + 10_000;
  while (isAlive(tracked) && Date.now() < deadline) {
    await new Promise(resolveWait => setTimeout(resolveWait, 200));
  }
  signal('SIGKILL');
}

/** Run a command to completion, its output appended to `log`. Throws with the log's tail. */
function run(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; log: string },
) {
  const fd = openSync(options.log, 'a');
  try {
    writeFileSync(fd, `\n$ ${command} ${args.join(' ')}\n`);
    const result = spawnSync(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', fd, fd],
    });
    if (result.status !== 0) {
      fail(
        `${command} ${args.join(' ')} failed. Last lines of ${options.log}:\n${tail(options.log)}`,
      );
    }
  } finally {
    closeSync(fd);
  }
}

/** Run a command and return its standard output; its standard error goes to `log`. */
function capture(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; log: string },
) {
  const fd = openSync(options.log, 'a');
  try {
    writeFileSync(fd, `\n$ ${command} ${args.join(' ')}\n`);
    const result = spawnSync(command, args, {
      cwd: options.cwd,
      env: options.env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', fd],
    });
    if (result.status !== 0) {
      writeFileSync(fd, result.stdout);
      fail(
        `${command} ${args.join(' ')} failed. Last lines of ${options.log}:\n${tail(options.log)}`,
      );
    }
    return result.stdout;
  } finally {
    closeSync(fd);
  }
}

function tail(path: string, lines = 30): string {
  if (!existsSync(path)) {
    return '(no log)';
  }
  return readFileSync(path, 'utf8').trimEnd().split('\n').slice(-lines).join('\n');
}

/** Start a long-running command in its own process group, its output going to `log`. */
function startDetached(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; log: string },
): TrackedProcess {
  const fd = openSync(options.log, 'a');
  writeFileSync(fd, `\n$ ${command} ${args.join(' ')}   (${new Date().toISOString()})\n`);
  const stdio: StdioOptions = ['ignore', fd, fd];
  const child = spawn(command, args, { cwd: options.cwd, env: options.env, stdio, detached: true });
  closeSync(fd);
  child.unref();
  if (child.pid === undefined) {
    fail(`Could not start ${command} ${args.join(' ')}`);
  }
  // No start time means it already exited; an empty one never matches, so it reads as stopped.
  return { pid: child.pid, started: processInfo(child.pid)?.started ?? '' };
}

async function waitFor(
  url: string,
  tracked: TrackedProcess,
  timeoutMs: number,
  log: string,
  what: string,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isAlive(tracked)) {
      fail(`The ${what} stopped before it answered. Last lines of ${log}:\n${tail(log)}`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) {
        return;
      }
    } catch {
      // Not listening yet.
    }
    await new Promise(resolveWait => setTimeout(resolveWait, 1000));
  }
  fail(`The ${what} did not answer on ${url} within ${timeoutMs / 1000}s. See ${log}.`);
}

// --- database ----------------------------------------------------------------------------------

function assertLocal(database: string): void {
  assertLocalDatabaseOnly(
    { host: CONNECTION.host, port: CONNECTION.port, db: database, user: CONNECTION.user },
    STACK_COMMAND,
    {},
    'It creates and drops dev-only databases, so it only runs against the local docker Postgres.',
  );
}

async function withAdminClient<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({
    host: CONNECTION.host,
    port: CONNECTION.port,
    user: CONNECTION.user,
    password: CONNECTION.password,
    database: 'postgres',
    ssl: CONNECTION.ssl,
    connectionTimeoutMillis: 3000,
  });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

async function postgresAnswers(): Promise<boolean> {
  try {
    await withAdminClient(client => client.query('SELECT 1'));
    return true;
  } catch {
    return false;
  }
}

async function ensurePostgres(main: string, log: string): Promise<void> {
  if (await postgresAnswers()) {
    return;
  }
  step(`Starting the dev Postgres from ${main}/docker/docker-compose.dev.yml`);
  run(
    'docker',
    ['compose', '-f', join(main, 'docker/docker-compose.dev.yml'), 'up', '-d', '--wait', 'db'],
    {
      cwd: main,
      env: BASE_ENV,
      log,
    },
  );
  if (!(await postgresAnswers())) {
    fail(`Postgres still does not answer on ${CONNECTION.host}:${CONNECTION.port}.`);
  }
}

async function databaseExists(database: string): Promise<boolean> {
  return withAdminClient(async client => {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      database,
    ]);
    return rowCount === 1;
  });
}

async function dropDatabase(database: string): Promise<void> {
  if (!isStackDatabaseName(database)) {
    fail(
      `Refusing to drop "${database}": ${STACK_COMMAND} only drops accounter_stack_* databases.`,
    );
  }
  assertLocal(database);
  // The name is checked against a pattern of letters, digits and underscores, so quoting is enough.
  await withAdminClient(client =>
    client.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`),
  );
}

async function createDatabase(database: string): Promise<void> {
  if (!isStackDatabaseName(database)) {
    fail(`Refusing to create "${database}": not an accounter_stack_* name.`);
  }
  await withAdminClient(client => client.query(`CREATE DATABASE "${database}"`));
}

// --- commands ----------------------------------------------------------------------------------

function printStack(state: StackState, apiKey?: string | null): void {
  const urls = stackUrls(state);
  const lines = [
    '',
    `✅ Stack "${state.name}" is running (slot ${state.slot})`,
    `   Checkout:  ${state.checkout}${state.branch ? ` (${state.branch})` : ''}`,
    `   Database:  ${state.database} on ${CONNECTION.host}:${CONNECTION.port}`,
    `   Server:    ${urls.graphql}`,
    `   Client:    ${urls.client}`,
    `   Signed in: owner ${state.ownerUserId} of "${state.business}" (dev auth)`,
  ];
  if (apiKey) {
    lines.push(
      `   API key:   ${apiKey}`,
      '              (scraper role; shown this once, send it as X-API-Key)',
    );
  }
  lines.push(
    `   Logs:      ${STACK_COMMAND} logs ${state.name}`,
    `   Stop:      ${STACK_COMMAND} down ${state.name}`,
    '',
  );
  console.log(lines.join('\n'));
}

async function up(
  options: Extract<ReturnType<typeof parseStackArgs>, { command: 'up' }>,
): Promise<void> {
  const checkout = checkoutRoot();
  const main = mainCheckout(checkout);
  const name = options.name ?? stateForCheckout(checkout)?.name ?? defaultStackName(checkout);
  const database = stackDatabaseName(name);
  assertLocal(database);

  const existing = readState(name);
  if (existing && resolve(existing.checkout) !== resolve(checkout)) {
    fail(`The stack "${name}" belongs to ${existing.checkout}. Pass --name <another name>.`);
  }
  if (
    existing &&
    options.business !== undefined &&
    options.business !== existing.business &&
    (isAlive(existing.processes.server) || isAlive(existing.processes.client))
  ) {
    fail(
      `The stack "${name}" runs the business "${existing.business}". To switch it to ` +
        `"${options.business}", run ${STACK_COMMAND} down ${name} first.`,
    );
  }
  // Restarting keeps the stack's business: the tenant's ids come from its name, so another name
  // would seed a second, empty business and sign in as its owner.
  const business = options.business ?? existing?.business ?? DEFAULT_TENANT_NAME;
  if (existing && isAlive(existing.processes.server) && isAlive(existing.processes.client)) {
    if (options.fresh) {
      fail(
        `The stack "${name}" is running. Run ${STACK_COMMAND} down ${name} first, then up --fresh.`,
      );
    }
    printStack(existing);
    return;
  }
  if (existing) {
    // Half running: start over with both.
    await stopGroup(existing.processes.server);
    await stopGroup(existing.processes.client);
  }

  // Reserve a slot before the slow work, so a second `up` running at the same time picks another.
  const state = await withLock(async () => {
    const taken = new Set(
      allStates()
        .filter(other => other.name !== name)
        .map(other => other.slot),
    );
    const keep =
      existing &&
      !taken.has(existing.slot) &&
      (await isPortFree(existing.serverPort)) &&
      (await isPortFree(existing.clientPort));
    const slot = keep ? existing.slot : await pickSlot(taken, isPortFree);
    if (slot === undefined) {
      fail(
        `Every slot is taken. Run ${STACK_COMMAND} ls, and ${STACK_COMMAND} down one you no longer need.`,
      );
    }
    const ports = slotPorts(slot);
    const reserved: StackState = {
      name,
      slot,
      checkout,
      branch: currentBranch(checkout),
      database,
      serverPort: ports.server,
      clientPort: ports.client,
      business,
      businessId: existing?.businessId ?? '',
      ownerUserId: existing?.ownerUserId ?? '',
      processes: { server: null, client: null },
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    writeState(reserved);
    return reserved;
  });

  const setupLog = logPath(name, 'setup');
  writeFileSync(setupLog, `${STACK_COMMAND} up ${name} at ${new Date().toISOString()}\n`);
  const dbEnv = { ...BASE_ENV, ...postgresEnv(CONNECTION, database) };

  if (options.install) {
    step('yarn install');
    run('yarn', ['install'], { cwd: checkout, env: BASE_ENV, log: setupLog });
  }

  await ensurePostgres(main, setupLog);

  if (options.fresh && (await databaseExists(database))) {
    step(`Dropping ${database} (--fresh)`);
    await dropDatabase(database);
  }
  if (!(await databaseExists(database))) {
    step(`Creating ${database}`);
    await createDatabase(database);
  }

  step(`Applying this checkout's migrations to ${database}`);
  run('yarn', ['workspace', '@accounter-helper/migrations', 'migration:run'], {
    cwd: checkout,
    env: dbEnv,
    log: setupLog,
  });

  step(`Seeding the tenant "${business}"`);
  const tenantOutput = capture('yarn', ['local:tenant', '--name', business, '--json'], {
    cwd: checkout,
    env: dbEnv,
    log: setupLog,
  });
  const tenantLine = tenantOutput.trim().split('\n').at(-1) ?? '';
  const tenant = JSON.parse(tenantLine) as {
    businessId: string;
    ownerUserId: string;
    apiKey: { plaintext: string | null };
  };
  state.businessId = tenant.businessId;
  state.ownerUserId = tenant.ownerUserId;
  writeState(state);

  if (options.codegen) {
    step('yarn generate');
    run('yarn', ['generate'], { cwd: checkout, env: dbEnv, log: setupLog });
    step('yarn build:tools');
    run('yarn', ['build:tools'], { cwd: checkout, env: BASE_ENV, log: setupLog });
  }

  const serverLog = logPath(name, 'server');
  const clientLog = logPath(name, 'client');
  step(`Starting the server on port ${state.serverPort} (log: ${serverLog})`);
  state.processes.server = startDetached('yarn', ['workspace', '@accounter/server', 'dev'], {
    cwd: checkout,
    env: { ...BASE_ENV, ...serverEnv(CONNECTION, state) },
    log: serverLog,
  });
  writeState(state);
  step(`Starting the client on port ${state.clientPort} (log: ${clientLog})`);
  state.processes.client = startDetached(
    'yarn',
    ['workspace', '@accounter/client', 'dev', '--port', String(state.clientPort), '--strictPort'],
    { cwd: checkout, env: { ...BASE_ENV, ...clientEnv(state) }, log: clientLog },
  );
  writeState(state);

  const urls = stackUrls(state);
  try {
    step('Waiting for the server (it builds first)');
    await waitFor(
      `http://localhost:${state.serverPort}/ready`,
      state.processes.server,
      SERVER_READY_TIMEOUT_MS,
      serverLog,
      'server',
    );
    step('Waiting for the client');
    await waitFor(
      urls.client,
      state.processes.client,
      CLIENT_READY_TIMEOUT_MS,
      clientLog,
      'client',
    );
  } catch (error) {
    await stopGroup(state.processes.server);
    await stopGroup(state.processes.client);
    state.processes = { server: null, client: null };
    writeState(state);
    throw error;
  }

  printStack(state, tenant.apiKey.plaintext);
}

function ls(): void {
  const states = allStates();
  if (states.length === 0) {
    console.log(`No stacks. Start one in a checkout with ${STACK_COMMAND} up.`);
    return;
  }
  const rows = states.map(state => {
    const server = isAlive(state.processes.server);
    const client = isAlive(state.processes.client);
    const status = server && client ? 'running' : server || client ? 'partly running' : 'stopped';
    const urls = stackUrls(state);
    return [
      state.name,
      String(state.slot),
      status,
      state.database,
      urls.graphql,
      urls.client,
      state.branch ?? '',
      state.checkout,
    ];
  });
  const header = ['NAME', 'SLOT', 'STATUS', 'DATABASE', 'SERVER', 'CLIENT', 'BRANCH', 'CHECKOUT'];
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map(row => row[column].length)),
  );
  for (const row of [header, ...rows]) {
    console.log(
      row
        .map((cell, column) => cell.padEnd(widths[column]))
        .join('  ')
        .trimEnd(),
    );
  }
}

function resolveStack(name: string | undefined): StackState {
  if (name !== undefined) {
    return readState(name) ?? fail(`No stack named "${name}". Run ${STACK_COMMAND} ls.`);
  }
  const checkout = checkoutRoot();
  return (
    stateForCheckout(checkout) ??
    fail(`This checkout has no stack. Name one: ${STACK_COMMAND} ls lists them.`)
  );
}

async function down(
  options: Extract<ReturnType<typeof parseStackArgs>, { command: 'down' }>,
): Promise<void> {
  const state = resolveStack(options.name);
  const main = existsSync(state.checkout) ? mainCheckout(state.checkout) : undefined;
  if (options.removeWorktree) {
    if (!main) {
      fail(`${state.checkout} no longer exists; run without --remove-worktree.`);
    }
    if (resolve(main) === resolve(state.checkout)) {
      fail(`${state.checkout} is the main checkout; --remove-worktree only removes worktrees.`);
    }
    // Checked before anything is stopped or dropped, so a refusal leaves the stack as it was.
    if (!options.force && git(['status', '--porcelain'], state.checkout) !== '') {
      fail(
        `${state.checkout} has uncommitted or untracked changes, so git would refuse to remove ` +
          'it. Commit or discard them, or pass --force to delete them with the worktree. ' +
          'Nothing was stopped or dropped.',
      );
    }
  }

  step(`Stopping the server and the client of "${state.name}"`);
  await stopGroup(state.processes.server);
  await stopGroup(state.processes.client);

  if (options.keepDb) {
    step(`Keeping ${state.database}`);
  } else if (await postgresAnswers()) {
    step(`Dropping ${state.database}`);
    await dropDatabase(state.database);
  } else {
    console.warn(`Postgres does not answer, so ${state.database} was not dropped.`);
  }

  rmSync(statePath(state.name), { force: true });
  for (const which of ['server', 'client', 'setup'] as const) {
    rmSync(logPath(state.name, which), { force: true });
  }

  if (options.removeWorktree && main) {
    step(`Removing the worktree ${state.checkout}`);
    const args = ['worktree', 'remove', ...(options.force ? ['--force'] : []), state.checkout];
    const result = spawnSync('git', args, { cwd: main, encoding: 'utf8' });
    if (result.status !== 0) {
      fail(
        `git ${args.join(' ')} failed: ${result.stderr.trim()}\n` +
          `The stack is already down; remove the worktree with git worktree remove.`,
      );
    }
    if (state.branch) {
      console.log(`   The branch ${state.branch} is kept.`);
    }
  }
  console.log(`✅ Stack "${state.name}" is down.`);
}

function logs(options: Extract<ReturnType<typeof parseStackArgs>, { command: 'logs' }>): void {
  const state = resolveStack(options.name);
  const files = (options.which === 'both' ? (['server', 'client'] as const) : [options.which]).map(
    which => logPath(state.name, which),
  );
  spawnSync('tail', ['-n', '50', '-F', ...files], { stdio: 'inherit' });
}

async function main(): Promise<void> {
  const command = parseStackArgs(process.argv.slice(2));
  switch (command.command) {
    case 'help':
      console.log(USAGE);
      return;
    case 'up':
      return up(command);
    case 'ls':
      return ls();
    case 'down':
      return down(command);
    case 'logs':
      return logs(command);
  }
}

main().catch((error: unknown) => {
  console.error(`❌ ${STACK_COMMAND} failed:\n${(error as Error).message ?? error}`);
  process.exit(1);
});
