import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import type { ServerTarget } from './database.js';

/** Fixed in `packages/server/src/index.ts`. */
export const SERVER_PORT = 4000;
export const GRAPHQL_URL = `http://localhost:${SERVER_PORT}/graphql`;

/**
 * Everything the server reads that could otherwise come from a `.env`: the replay never lets a
 * value fall through to one (the root `.env` may point at a deployed database). As in the client
 * e2e setup (`packages/client/e2e/playwright.config.ts`).
 */
function serverEnv(database: string, target: ServerTarget): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TEST_ENV_FILE: '/dev/null',
    AUTH0_DOMAIN: '',
    AUTH0_AUDIENCE: '',
    AUTH0_CLIENT_ID: '',
    AUTH0_CLIENT_SECRET: '',
    AUTH0_MANAGEMENT_AUDIENCE: '',
    HIVE_TOKEN: '',
    OTEL_ENABLED: '0',
    POSTGRES_HOST: target.host,
    POSTGRES_PORT: String(target.port),
    POSTGRES_USER: target.user,
    POSTGRES_PASSWORD: target.password,
    POSTGRES_DB: database,
    POSTGRES_SSL: '0',
    ALLOW_DEV_AUTH: '1',
    CREDENTIALS_ENCRYPTION_KEY: '0'.repeat(64),
    PRICE_INDEX_SYNC_ENABLED: '0',
    EXCHANGE_RATES_SYNC_ENABLED: '0',
    POSTGRES_MONITOR_INTERVAL_MS: '0',
    SERVER_LOG_LEVEL: 'warn',
    NODE_ENV: 'production',
  };
}

export async function assertPortFree(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once('error', () =>
      reject(
        new Error(
          `Port ${SERVER_PORT} is taken. The replay starts its own server there: stop whatever ` +
            'runs on it (a dev server, the e2e suite) and run again.',
        ),
      ),
    );
    probe.listen(SERVER_PORT, () => probe.close(() => resolve()));
  });
}

/**
 * The built server of one checkout, against one clone. It is restarted when it dies: a charge whose
 * ledger generation throws outside a resolver can take the process down, and the replay goes on.
 */
export class ReplayServer {
  private child: ChildProcess | null = null;
  private starting: Promise<void> | null = null;
  public restarts = 0;

  constructor(
    private readonly checkout: string,
    private readonly database: string,
    private readonly target: ServerTarget,
    private readonly logFile: string,
  ) {}

  private async spawnAndWait(): Promise<void> {
    const log = createWriteStream(this.logFile, { flags: 'a' });
    const child = spawn('node', ['dist/index.js'], {
      cwd: path.join(this.checkout, 'packages/server'),
      env: serverEnv(this.database, this.target),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout?.pipe(log);
    child.stderr?.pipe(log);
    child.once('exit', () => {
      if (this.child === child) {
        this.child = null;
      }
    });
    this.child = child;

    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      if (this.child !== child) {
        throw new Error(`The server exited while starting; see ${this.logFile}`);
      }
      try {
        const response = await fetch(GRAPHQL_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query: '{ __typename }' }),
        });
        if (response.ok) {
          return;
        }
      } catch {
        // not up yet
      }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error(`The server did not start within two minutes; see ${this.logFile}`);
  }

  async start(): Promise<void> {
    this.starting ??= this.spawnAndWait().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  isUp(): boolean {
    return this.child !== null && this.starting === null;
  }

  /** Brings it back after it died. Concurrent callers share one restart. */
  async ensureUp(): Promise<void> {
    if (this.child && !this.starting) {
      return;
    }
    if (!this.starting) {
      this.restarts += 1;
    }
    await this.start();
  }

  async stop(): Promise<void> {
    const child = this.child;
    this.child = null;
    if (!child) {
      return;
    }
    await new Promise<void>(resolve => {
      child.once('exit', () => resolve());
      child.kill('SIGTERM');
      setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 10_000).unref();
    });
  }
}
