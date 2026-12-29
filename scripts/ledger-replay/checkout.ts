/**
 * What a replay needs from git and yarn: a built checkout of each version of the code, and the
 * environment its commands run in. Shared by `yarn ledger:replay` and `yarn taxes:replay`.
 */
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ServerTarget } from './database.js';

export const DEFAULT_ROOT = path.join(os.homedir(), 'accounter-backups', 'replay');

export async function exec(
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv; logFile: string },
): Promise<string> {
  const out = createWriteStream(options.logFile, { flags: 'a' });
  out.write(`\n$ ${command} ${args.join(' ')}  (in ${options.cwd})\n`);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    child.stdout.on('data', chunk => {
      stdout += chunk;
      out.write(chunk);
    });
    child.stderr.pipe(out);
    child.once('error', reject);
    child.once('exit', code => {
      out.end();
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(
          new Error(`${command} ${args.join(' ')} failed (exit ${code}); see ${options.logFile}`),
        );
      }
    });
  });
}

/** The repository this script runs from, as its main checkout (not a worktree of it). */
export async function repoRoot(logFile: string): Promise<string> {
  const common = await exec('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: process.cwd(),
    logFile,
  });
  return path.dirname(common);
}

export function assertOutsideRepo(dir: string, root: string) {
  const relative = path.relative(root, path.resolve(dir));
  if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
    throw new Error(
      `Refusing to write the replay into the repository (${dir}): it holds the source's data. ` +
        `Leave --out unset (${DEFAULT_ROOT}) or point it outside ${root}.`,
    );
  }
}

/** A detached worktree of `ref`, installed and with the server built, cached by commit. */
export async function ensureCheckout(params: {
  ref: string;
  root: string;
  cacheDir: string;
  logFile: string;
}): Promise<{ commit: string; dir: string; built: boolean }> {
  const { ref, root, cacheDir, logFile } = params;
  // Resolved where the command runs, so HEAD is the checkout it was run from.
  const commit = await exec('git', ['rev-parse', '--verify', `${ref}^{commit}`], {
    cwd: process.cwd(),
    logFile,
  });
  const dir = path.join(cacheDir, commit);
  if (!existsSync(dir)) {
    await mkdir(cacheDir, { recursive: true });
    await exec('git', ['worktree', 'add', '--detach', dir, commit], { cwd: root, logFile });
  }
  return { commit, dir, built: existsSync(path.join(dir, '.replay-built')) };
}

export function postgresEnv(target: ServerTarget, database: string): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of ['ALLOW_REMOTE_DB', 'ALLOW_DEMO_SEED', 'ALLOW_DEMO_SEED_DATABASE', 'PGHOST']) {
    delete env[key];
  }
  return {
    ...env,
    ENFORCE_LOCAL_DB: '1',
    TEST_ENV_FILE: '/dev/null',
    POSTGRES_HOST: target.host,
    POSTGRES_PORT: String(target.port),
    POSTGRES_USER: target.user,
    POSTGRES_PASSWORD: target.password,
    POSTGRES_DB: database,
    POSTGRES_SSL: '0',
  };
}

export type Checkout = Awaited<ReturnType<typeof ensureCheckout>>;

/**
 * Brings a clone to the checkout's latest migration, and installs and builds the checkout's server
 * the first time its commit is replayed. `env` is `postgresEnv` of the clone.
 */
export async function migrateAndBuild(params: {
  checkout: Checkout;
  env: NodeJS.ProcessEnv;
  logFile: string;
  log: (message: string) => void;
}): Promise<void> {
  const { checkout, env, logFile, log } = params;
  if (!checkout.built) {
    log('installing dependencies (first run of this commit)');
    await exec('yarn', ['install', '--immutable'], { cwd: checkout.dir, env, logFile });
  }
  log('running its migrations on the clone');
  await exec('yarn', ['workspace', '@accounter-helper/migrations', 'migration:run'], {
    cwd: checkout.dir,
    env,
    logFile,
  });
  if (!checkout.built) {
    log('building the server (first run of this commit)');
    await exec('yarn', ['generate'], { cwd: checkout.dir, env, logFile });
    await exec('yarn', ['build:tools'], { cwd: checkout.dir, env, logFile });
    await exec('yarn', ['workspace', '@accounter/server', 'build'], {
      cwd: checkout.dir,
      env,
      logFile,
    });
    await writeFile(path.join(checkout.dir, '.replay-built'), `${checkout.commit}\n`);
  }
}
